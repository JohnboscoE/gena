package tests

import (
	"strings"
	"testing"

	"gno.land/p/gnoswap/gnsmath/v1"
	prbac "gno.land/p/gnoswap/rbac/v1"
	"gno.land/p/nt/grc721/v0"
	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"

	_ "gno.land/r/gnoswap/common/v1"
	_ "gno.land/r/gnoswap/pool/v1"
	_ "gno.land/r/gnoswap/position/v1"
	_ "gno.land/r/gnoswap/protocol_fee/v1"
	_ "gno.land/r/gnoswap/rbac/v1"
	_ "gno.land/r/gnoswap/router/v1"
	_ "gno.land/r/gnoswap/staker/v1"

	"gno.land/r/gena/gena"
	"gno.land/r/gnoswap/access/v1"
	"gno.land/r/gnoswap/gnft"
	"gno.land/r/gnoswap/pool"
	"gno.land/r/gnoswap/position"
	"gno.land/r/gnoswap/router"
	"gno.land/r/nt/grc20reg/v0"
	"gno.land/r/onbloc/bar"
	"gno.land/r/onbloc/baz"
	"gno.land/r/onbloc/foo"
	"gno.land/r/onbloc/qux"
)

// These tests run against the real GnoSwap contracts. Each uses its own pool.
// Block time is five seconds.

const (
	maxInt   int64 = 9223372036854775807
	deadline int64 = 9999999999

	BAR = "gno.land/r/onbloc/bar.BAR"
	FOO = "gno.land/r/onbloc/foo.FOO"
	BAZ = "gno.land/r/onbloc/baz.BAZ"
	QUX = "gno.land/r/onbloc/qux.QUX"

	period = 3600
	blocks = period / 5
)

var (
	admin, _      = access.GetAddress(prbac.ROLE_ADMIN.String())
	poolAddr, _   = access.GetAddress(prbac.ROLE_POOL.String())
	routerAddr, _ = access.GetAddress(prbac.ROLE_ROUTER.String())

	alice    = testutils.TestAddress("alice") // owner
	bot      = testutils.TestAddress("bot")   // agent
	stranger = testutils.TestAddress("stranger")
	genaAddr = testing.NewCodeRealm("gno.land/r/gena/gena").Address()
)

func approve(cur realm, token string, spender address) {
	switch token {
	case BAR:
		bar.Approve(cross(cur), spender, maxInt)
	case FOO:
		foo.Approve(cross(cur), spender, maxInt)
	case BAZ:
		baz.Approve(cross(cur), spender, maxInt)
	case QUX:
		qux.Approve(cross(cur), spender, maxInt)
	}
}

func transfer(cur realm, token string, to address, amount int64) {
	switch token {
	case BAR:
		bar.Transfer(cross(cur), to, amount)
	case FOO:
		foo.Transfer(cross(cur), to, amount)
	case BAZ:
		baz.Transfer(cross(cur), to, amount)
	case QUX:
		qux.Transfer(cross(cur), to, amount)
	}
}

func balance(token string, who address) int64 { return grc20reg.MustGet(token).BalanceOf(who) }

// world is a pool at tick 0 with full-range liquidity from the admin, plus one
// position owned by alice.
type world struct {
	t0, t1 string
	fee    uint32
	key    string
	id     uint64
}

func newPool(cur realm, t0, t1 string, fee uint32, background string) *world {
	testing.SetRealm(testing.NewUserRealm(admin))
	pool.SetPoolCreationFee(cross(cur), 0)
	pool.CreatePool(cross(cur), t0, t1, fee, gnsmath.TickMathGetSqrtRatioAtTick(0).ToString())
	pool.IncreaseObservationCardinalityNext(cross(cur), t0, t1, fee, 500)
	w := &world{t0: t0, t1: t1, fee: fee, key: pool.GetPoolPath(t0, t1, fee)}
	for _, t := range []string{t0, t1} {
		approve(cur, t, poolAddr)
		approve(cur, t, routerAddr)
	}
	if background != "" {
		spacing, _ := pool.GetTickSpacing(w.key)
		edge := 887272 / spacing * spacing
		position.Mint(cross(cur), t0, t1, fee, -edge, edge, background, background, "0", "0", deadline, admin, "")
	}
	return w
}

func (w *world) mint(cur realm, owner address, lower, upper int32, amount string) uint64 {
	testing.SetRealm(testing.NewUserRealm(admin))
	id, _, _, _ := position.Mint(cross(cur), w.t0, w.t1, w.fee, lower, upper, amount, amount, "0", "0", deadline, owner, "")
	return id
}

// trade swaps as the admin, then lets some time pass.
func (w *world) trade(cur realm, sell0 bool, amount string, wait int64) {
	testing.SetRealm(testing.NewUserRealm(admin))
	in, out := w.t0, w.t1
	if !sell0 {
		in, out = out, in
	}
	router.ExactInSingleSwapRoute(cross(cur), in, out, amount, in+":"+out+":"+ufmt.Sprintf("%d", w.fee), "0", "0", deadline, "")
	testing.SkipHeights(wait)
}

func (w *world) tick() int32 { t, _ := pool.GetSlot0Tick(w.key); return t }

// enter deposits a position for alice and posts a bond for the bot. Terms:
// quoted in token0, 20% share, 5% bond, one hour.
func (w *world) enter(cur realm, lower, upper int32, amount string) {
	w.id = w.mint(cur, alice, lower, upper, amount)
	testing.SetRealm(testing.NewUserRealm(admin))
	transfer(cur, w.t0, bot, 10000000)
	testing.SetRealm(testing.NewUserRealm(alice))
	gnft.Approve(cross(cur), genaAddr, tid(w.id))
	gena.Deposit(cross(cur), w.id, address(""), true, 1000, 10, 6000, 100, period, 2000, 500)
	testing.SetRealm(testing.NewUserRealm(bot))
	approve(cur, w.t0, genaAddr)
	gena.PostBond(cross(cur), w.t0, 10000000)
}

func (w *world) move(cur realm, lower, upper int32, sell0 bool, amountIn int64) {
	testing.SetRealm(testing.NewUserRealm(bot))
	gena.Rebalance(cross(cur), w.id, 1, lower, upper, sell0, amountIn, 0, "test move")
}

func (w *world) last() gena.Move {
	h := gena.GetHistory(w.id)
	return h[len(h)-1]
}

func tid(id uint64) grc721.TokenID { return grc721.TokenID(ufmt.Sprintf("%d", id)) }

// solvent checks that the realm holds exactly the bonds it owes, no more and
// no less. Every fee, leftover and payout must have gone to someone.
func solvent(t *testing.T, tokens ...string) {
	t.Helper()
	for _, token := range tokens {
		free, locked := gena.GetBond(bot, token)
		if got := balance(token, genaAddr); got != free+locked {
			t.Errorf("realm holds %d %s but owes %d", got, token, free+locked)
		}
	}
}

func refuses(t *testing.T, want string, f func()) {
	t.Helper()
	r := revive(f)
	if got := ufmt.Sprintf("%v", r); r == nil || !strings.Contains(got, want) {
		t.Errorf("want refusal %q, got %q", want, got)
	}
}

// The price leaves the range and stays out. The agent follows it, trading goes
// on there, and it earns a share of what it added.
func TestHelpfulMovePaysAgent(cur realm, t *testing.T) {
	w := newPool(cur, BAR, FOO, 3000, "1000000000")
	w.enter(cur, -600, 600, "50000000")
	w.trade(cur, true, "150000000", 100)
	if w.tick() > -600 {
		t.Fatalf("price should be out of range, tick %d", w.tick())
	}
	w.move(cur, -1740, -1140, true, 8000000)
	for i := 0; i < 6; i++ {
		w.trade(cur, false, "20000000", blocks/12)
		w.trade(cur, true, "20000000", blocks/12)
	}
	before0, before1 := balance(BAR, bot), balance(FOO, bot)
	testing.SetRealm(testing.NewUserRealm(stranger)) // anyone can settle
	gena.Settle(cross(cur), w.id)

	m := w.last()
	t.Logf("managed %d alone %d paid %d tick %d", m.Managed, m.Alone, m.AgentPaid, m.PriceTick)
	if m.Outcome != gena.Won || m.Managed <= m.Alone {
		t.Fatalf("agent should have won, got %s", m.Outcome)
	}
	if want := (m.Managed - m.Alone) * 2000 / 10000; m.AgentPaid != want {
		t.Errorf("agent paid %d, want %d", m.AgentPaid, want)
	}
	if balance(BAR, bot) <= before0 && balance(FOO, bot) <= before1 {
		t.Error("agent received nothing")
	}
	if free, locked := gena.GetBond(bot, BAR); locked != 0 || free != 10000000 {
		t.Errorf("bond should be whole again: free %d locked %d", free, locked)
	}
	solvent(t, BAR, FOO)

	testing.SetRealm(testing.NewUserRealm(alice))
	gena.Withdraw(cross(cur), w.id)
	if o, _ := gnft.OwnerOf(tid(w.id)); o != alice {
		t.Error("owner did not get the position back")
	}
	solvent(t, BAR, FOO)
}

// The agent abandons a range that keeps earning, at a cost, and pays for it.
func TestHarmfulMoveCostsBond(cur realm, t *testing.T) {
	w := newPool(cur, BAR, FOO, 10000, "1000000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	_, b0 := gena.GetBond(bot, BAR)
	w.move(cur, 200, 1000, true, 8000000) // sells into a range above the price
	for i := 0; i < 6; i++ {
		w.trade(cur, true, "20000000", blocks/12)
		w.trade(cur, false, "20000000", blocks/12)
	}
	freeBefore, locked := gena.GetBond(bot, BAR)
	if b0 != 0 || locked == 0 {
		t.Fatal("bond should be locked during scoring")
	}
	ownerBefore := balance(BAR, alice)
	testing.SetRealm(testing.NewUserRealm(stranger))
	gena.Settle(cross(cur), w.id)

	m := w.last()
	t.Logf("managed %d alone %d owner paid %d", m.Managed, m.Alone, m.OwnerPaid)
	if m.Outcome != gena.Lost || m.OwnerPaid == 0 {
		t.Fatalf("agent should have lost, got %s", m.Outcome)
	}
	if balance(BAR, alice) < ownerBefore+m.OwnerPaid {
		t.Error("owner was not compensated")
	}
	if free, locked := gena.GetBond(bot, BAR); locked != 0 || free != freeBefore+m.Bond-m.OwnerPaid {
		t.Errorf("bond is wrong: free %d locked %d", free, locked)
	}
	if r := gena.GetRecord(bot); r.Lost != 1 || r.NetPPM >= 0 && r.Won == 0 {
		t.Error("track record is wrong")
	}
	solvent(t, BAR, FOO)
}

// Two identical pools see the same trades. In one the agent moves the position,
// in the other nobody does. The "left alone" figure from the first should match
// what really happened in the second.
func TestLeftAloneMatchesAnUntouchedTwin(cur realm, t *testing.T) {
	w := newPool(cur, BAR, FOO, 500, "1000000000")
	twin := newPool(cur, BAZ, QUX, 500, "1000000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	twin.id = twin.mint(cur, alice, -600, 600, "50000000")
	w.move(cur, -200, 200, false, 0)
	for i := 0; i < 6; i++ {
		for _, p := range []*world{w, twin} {
			p.trade(cur, true, "15000000", 0)
		}
		testing.SkipHeights(blocks / 12)
		for _, p := range []*world{w, twin} {
			p.trade(cur, false, "15000000", 0)
		}
		testing.SkipHeights(blocks / 12)
	}
	testing.SetRealm(testing.NewUserRealm(stranger))
	gena.Settle(cross(cur), w.id)
	m := w.last()

	// Near tick 0 the two tokens are worth about the same.
	a0, a1, _ := position.GetPositionTokenBalances(twin.id)
	f0, f1, _ := position.GetUnclaimedFee(twin.id)
	fees := atoi(f0) + atoi(f1)
	real := a0 + a1 + fees
	t.Logf("alone %d, twin %d of which fees %d, tick %d", m.Alone, real, fees, m.PriceTick)
	if d := abs(m.Alone - real); d > fees/5 {
		t.Errorf("left-alone value is off by %d, fees were %d", d, fees)
	}
}

// Moving the range by a hair is doing nothing, so it must not look clever. The
// position dominates this pool, which is where a naive score goes wrong.
func TestTinyMoveEarnsNothing(cur realm, t *testing.T) {
	w := newPool(cur, BAZ, QUX, 3000, "1000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	w.move(cur, -660, 600, false, 0)
	for i := 0; i < 6; i++ {
		w.trade(cur, true, "15000000", blocks/12)
		w.trade(cur, false, "15000000", blocks/12)
	}
	f0, f1, _ := position.GetUnclaimedFee(w.id)
	fees := atoi(f0) + atoi(f1)
	testing.SetRealm(testing.NewUserRealm(stranger))
	gena.Settle(cross(cur), w.id)
	m := w.last()
	t.Logf("managed %d alone %d fees %d paid %d", m.Managed, m.Alone, fees, m.AgentPaid)
	if m.AgentPaid*50 > fees {
		t.Errorf("agent was paid %d for doing nothing", m.AgentPaid)
	}
}

// After the agent leaves, the old range holds only the shadow. A small trade
// there earns the shadow a huge rate. That must not become a huge loss.
func TestTradesInEmptyRangeCannotFakeALoss(cur realm, t *testing.T) {
	w := newPool(cur, BAR, QUX, 500, "")
	w.mint(cur, admin, -300, -10, "50000000") // someone else, below the price
	testing.SkipHeights(100)
	w.enter(cur, 0, 200, "50000000")
	w.move(cur, -200, 0, true, 1000) // now the old range is empty but for the shadow
	if m, ok := gena.GetLive(w.id); !ok || m.NewUpper != 0 {
		t.Fatal("move failed")
	}
	_, aloneBefore := gena.LiveScore(w.id)
	testing.SetRealm(testing.NewUserRealm(alice))
	for i := 0; i < 5; i++ {
		w.trade(cur, false, "40000", 2)
		w.trade(cur, true, "40000", 2)
	}
	testing.SkipHeights(100)
	_, alone := gena.LiveScore(w.id)
	t.Logf("left alone went from %d to %d on 400000 of trades", aloneBefore, alone)
	// All fees paid were under 0.05% of 400000.
	if alone-aloneBefore > 1000 {
		t.Errorf("trades faked %d of missed fees", alone-aloneBefore)
	}
}

// An owner who leaves early cannot collect the bond for the cost of the swap.
func TestLeavingEarlyCannotTakeTheBond(cur realm, t *testing.T) {
	w := newPool(cur, BAZ, QUX, 10000, "1000000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	w.move(cur, -1000, 200, false, 1000000)
	testing.SkipHeights(20)
	if managed, alone := gena.LiveScore(w.id); managed >= alone {
		t.Fatal("a fresh move should be behind by its swap costs")
	}
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.Withdraw(cross(cur), w.id)
	if free, locked := gena.GetBond(bot, BAZ); locked != 0 || free < 10000000 {
		t.Errorf("agent lost bond: free %d locked %d", free, locked)
	}
	if o, _ := gnft.OwnerOf(tid(w.id)); o != alice {
		t.Error("owner did not get the position back")
	}
	solvent(t, BAZ, QUX)
}

// Everything an agent, an owner or a stranger must not be able to do.
func TestRefusals(cur realm, t *testing.T) {
	w := newPool(cur, BAR, FOO, 100, "1000000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	free, _ := gena.GetBond(bot, BAR)

	testing.SetRealm(testing.NewUserRealm(stranger))
	refuses(t, "only the owner", func() { gena.Withdraw(cross(cur), w.id) })
	refuses(t, "only the owner", func() { gena.ForceWithdraw(cross(cur), w.id) })
	refuses(t, "only the owner", func() { gena.SetPaused(cross(cur), w.id, true) })
	refuses(t, "needs a bond", func() { gena.Rebalance(cross(cur), w.id, 1, -500, 500, false, 0, 0, "x") })
	refuses(t, "free bond is 0", func() { gena.WithdrawBond(cross(cur), BAR, 1) })
	refuses(t, "nothing to settle", func() { gena.Settle(cross(cur), w.id) })

	testing.SetRealm(testing.NewUserRealm(bot))
	refuses(t, "only the owner", func() { gena.Withdraw(cross(cur), w.id) })
	refuses(t, "revision 1", func() { gena.Rebalance(cross(cur), w.id, 2, -500, 500, false, 0, 0, "x") })
	refuses(t, "give a reason", func() { gena.Rebalance(cross(cur), w.id, 1, -500, 500, false, 0, 0, "") })
	refuses(t, "already the range", func() { gena.Rebalance(cross(cur), w.id, 1, -600, 600, false, 0, 0, "x") })
	refuses(t, "width 8000", func() { gena.Rebalance(cross(cur), w.id, 1, -4000, 4000, false, 0, 0, "x") })
	refuses(t, "width -100", func() { gena.Rebalance(cross(cur), w.id, 1, 100, 0, false, 0, 0, "x") })
	refuses(t, "centred 5000 ticks", func() { gena.Rebalance(cross(cur), w.id, 1, 4500, 5500, false, 0, 0, "x") })
	refuses(t, "free bond", func() { gena.WithdrawBond(cross(cur), BAR, free+1) })

	// Owner's controls.
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.SetPaused(cross(cur), w.id, true)
	testing.SetRealm(testing.NewUserRealm(bot))
	refuses(t, "paused", func() { gena.Rebalance(cross(cur), w.id, 1, -500, 500, false, 0, 0, "x") })
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.SetPaused(cross(cur), w.id, false)
	gena.SetRules(cross(cur), w.id, stranger, true, 1000, 10, 6000, 100, period, 2000, 500)
	testing.SetRealm(testing.NewUserRealm(bot))
	refuses(t, "chose another agent", func() { gena.Rebalance(cross(cur), w.id, 2, -500, 500, false, 0, 0, "x") })
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.SetRules(cross(cur), w.id, address(""), true, 1000, 10, 6000, 100, period, 2000, 500)
	refuses(t, "share must be", func() {
		gena.SetRules(cross(cur), w.id, address(""), true, 1000, 10, 6000, 100, period, 9000, 500)
	})

	// While a move is scored.
	testing.SetRealm(testing.NewUserRealm(bot))
	gena.Rebalance(cross(cur), w.id, 3, -500, 500, false, 0, 0, "fine")
	refuses(t, "still being scored", func() { gena.Rebalance(cross(cur), w.id, 3, -600, 600, false, 0, 0, "x") })
	refuses(t, "still being scored", func() { gena.Settle(cross(cur), w.id) })
	free, _ = gena.GetBond(bot, BAR)
	refuses(t, "free bond", func() { gena.WithdrawBond(cross(cur), BAR, free+1) })
	testing.SetRealm(testing.NewUserRealm(alice))
	refuses(t, "move is being scored", func() {
		gena.SetRules(cross(cur), w.id, address(""), true, 1000, 10, 6000, 100, period, 2000, 500)
	})
	refuses(t, "use Withdraw", func() { gena.ForceWithdraw(cross(cur), w.id) })
}

// The last tests end in refusals that happen partway through a move. A chain
// would undo those, the test runner does not, so nothing follows them.

func TestPushedPriceIsRefused(cur realm, t *testing.T) {
	w := newPool(cur, BAZ, QUX, 100, "1000000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	w.trade(cur, true, "100000000", 0) // same block
	testing.SetRealm(testing.NewUserRealm(bot))
	refuses(t, "from its average", func() {
		gena.Rebalance(cross(cur), w.id, 1, -2000, -1000, true, 1000000, 0, "x")
	})

	// Stuck for days: the owner can always get out.
	testing.SkipHeights(100)
	w.move(cur, -2000, -1000, true, 1000000)
	testing.SkipHeights(blocks + 3*24*720 + 1)
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.ForceWithdraw(cross(cur), w.id)
	if o, _ := gnft.OwnerOf(tid(w.id)); o != alice {
		t.Error("owner did not get the position back")
	}
	if _, locked := gena.GetBond(bot, BAZ); locked != 0 {
		t.Error("bond is still locked")
	}
	solvent(t, BAZ, QUX)
}

func TestBadSwapIsRefused(cur realm, t *testing.T) {
	w := newPool(cur, BAR, BAZ, 3000, "50000000")
	testing.SkipHeights(100)
	w.enter(cur, -600, 600, "50000000")
	testing.SetRealm(testing.NewUserRealm(bot))
	r := revive(func() {
		gena.Rebalance(cross(cur), w.id, 1, -1200, 0, true, 40000000, 0, "dump half")
	})
	if r == nil {
		t.Error("a swap with large price impact should be refused")
	}
	t.Logf("refused: %v", r)
}

func atoi(s string) int64 {
	var n int64
	for _, c := range s {
		n = n*10 + int64(c-'0')
	}
	return n
}

func abs(n int64) int64 {
	if n < 0 {
		return -n
	}
	return n
}

func TestRender(t *testing.T) {
	home := gena.Render("")
	for _, want := range []string{"beat doing nothing", "## Positions", "vault/", "## Agents"} {
		if !strings.Contains(home, want) {
			t.Errorf("home page is missing %q", want)
		}
	}
	id := gena.VaultIDs(0, 1)[0]
	page := gena.Render(ufmt.Sprintf("vault/%d", id))
	if !strings.Contains(page, "## Rules") || !strings.Contains(page, "## Moves") {
		t.Error("vault page is incomplete")
	}
	if !strings.Contains(gena.Render("agent/"+bot.String()), "Net score") {
		t.Error("agent page is incomplete")
	}
	if !strings.Contains(gena.Render("vault/<script>"), "No such vault") {
		t.Error("bad paths should be refused")
	}
	t.Log(home)
	t.Log(page)
}

func TestShortPriceHistoryIsRefused(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(admin))
	pool.SetPoolCreationFee(cross(cur), 0)
	pool.CreatePool(cross(cur), BAZ, FOO, 3000, gnsmath.TickMathGetSqrtRatioAtTick(0).ToString())
	w := &world{t0: BAZ, t1: FOO, fee: 3000, key: pool.GetPoolPath(BAZ, FOO, 3000)}
	approve(cur, BAZ, poolAddr)
	approve(cur, FOO, poolAddr)
	w.id = w.mint(cur, alice, -600, 600, "10000000")
	testing.SkipHeights(100)

	testing.SetRealm(testing.NewUserRealm(alice))
	gnft.Approve(cross(cur), genaAddr, tid(w.id))
	refuses(t, "price observations", func() {
		gena.Deposit(cross(cur), w.id, "", false, 1000, 10, 6000, 100, 3600, 2000, 500)
	})

	testing.SetRealm(testing.NewUserRealm(admin))
	pool.IncreaseObservationCardinalityNext(cross(cur), BAZ, FOO, 3000, 30)
	testing.SetRealm(testing.NewUserRealm(alice))
	gena.Deposit(cross(cur), w.id, "", false, 1000, 10, 6000, 100, 3600, 2000, 500)

	s := gena.View(w.id)
	if s.Vault.Owner != alice || s.Scoring || len(s.History) != 0 {
		t.Error("the view does not match a fresh deposit")
	}
	if abs(s.Value-20000000) > 10 || abs(s.BondNeeded-1000000) > 10 {
		t.Errorf("value %d, bond %d", s.Value, s.BondNeeded)
	}
}
