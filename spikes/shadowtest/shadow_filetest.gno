// PKGPATH: gno.land/r/gena/main

package main

import (
	"testing"

	"gno.land/p/gnoswap/gnsmath/v1"
	prbac "gno.land/p/gnoswap/rbac/v1"
	u256 "gno.land/p/gnoswap/uint256/v1"
	ufmt "gno.land/p/nt/ufmt/v0"

	_ "gno.land/r/gnoswap/common/v1"
	_ "gno.land/r/gnoswap/pool/v1"
	_ "gno.land/r/gnoswap/position/v1"
	_ "gno.land/r/gnoswap/protocol_fee/v1"
	_ "gno.land/r/gnoswap/rbac/v1"
	_ "gno.land/r/gnoswap/router/v1"
	_ "gno.land/r/gnoswap/staker/v1"

	"gno.land/r/gnoswap/access/v1"
	"gno.land/r/gnoswap/pool"
	"gno.land/r/gnoswap/position"
	rt "gno.land/r/gnoswap/router"
	"gno.land/r/onbloc/bar"
	"gno.land/r/onbloc/foo"
)

const (
	maxA    int64 = 9223372036854775807
	barPath       = "gno.land/r/onbloc/bar.BAR"
	fooPath       = "gno.land/r/onbloc/foo.FOO"
	dl      int64 = 9999999999
)

var (
	admin, _  = access.GetAddress(prbac.ROLE_ADMIN.String())
	poolA, _  = access.GetAddress(prbac.ROLE_POOL.String())
	routA, _  = access.GetAddress(prbac.ROLE_ROUTER.String())
	pp        = pool.GetPoolPath(barPath, fooPath, 3000)
)

func must(s string, err error) *u256.Uint {
	if err != nil {
		panic(err)
	}
	return u256.MustFromDecimal(s)
}

// inside returns fee growth inside [lo,up] (token0, token1), modulo 2^256.
func inside(lo, up int32) (*u256.Uint, *u256.Uint) {
	t, _ := pool.GetSlot0Tick(pp)
	one := func(g, ol, ou *u256.Uint) *u256.Uint {
		below, above := ol, ou
		if t < lo {
			below = new(u256.Uint).Sub(g, ol)
		}
		if t >= up {
			above = new(u256.Uint).Sub(g, ou)
		}
		r := new(u256.Uint).Sub(g, below)
		return r.Sub(r, above)
	}
	return one(must(pool.GetFeeGrowthGlobal0X128(pp)), must(pool.GetTickFeeGrowthOutside0X128(pp, lo)), must(pool.GetTickFeeGrowthOutside0X128(pp, up))),
		one(must(pool.GetFeeGrowthGlobal1X128(pp)), must(pool.GetTickFeeGrowthOutside1X128(pp, lo)), must(pool.GetTickFeeGrowthOutside1X128(pp, up)))
}

func owed(now, before *u256.Uint, liq string) string {
	d := new(u256.Uint).Sub(now, before)
	q128 := new(u256.Uint).Lsh(u256.NewUint(1), 128)
	return u256.MulDiv(d, u256.MustFromDecimal(liq), q128).ToString()
}

func swap(cur realm, in, out, amt string) {
	rt.ExactInSingleSwapRoute(cross(cur), in, out, amt, in+":"+out+":3000", "0", "0", dl, "")
}

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(admin))
	pool.SetPoolCreationFee(cross(cur), 0)
	pool.CreatePool(cross(cur), barPath, fooPath, 3000, gnsmath.TickMathGetSqrtRatioAtTick(0).ToString())
	for _, a := range []address{poolA, routA} {
		bar.Approve(cross(cur), a, maxA)
		foo.Approve(cross(cur), a, maxA)
	}
	mint := func(lo, up int32, amt string) (uint64, string) {
		id, l, _, _ := position.Mint(cross(cur), barPath, fooPath, 3000, lo, up, amt, amt, "0", "0", dl, admin, "")
		return id, l
	}
	mint(-887220, 887220, "1000000000")

	// A: control position that is really left alone. Shadow: dust, same range.
	ctl, L := mint(-600, 600, "50000000")
	sh, sl := mint(-600, 600, "1000")
	a0, a1 := inside(-600, 600)
	ufmt.Printf("control #%d L=%s, shadow #%d L=%s\n", ctl, L, sh, sl)

	swap(cur, barPath, fooPath, "20000000")
	swap(cur, fooPath, barPath, "30000000")
	swap(cur, barPath, fooPath, "200000000") // leaves range
	swap(cur, barPath, fooPath, "50000000")  // out of range volume: must not count
	swap(cur, fooPath, barPath, "240000000") // comes back
	t, _ := pool.GetSlot0Tick(pp)
	b0, b1 := inside(-600, 600)
	r0, r1, err := position.GetUnclaimedFee(ctl)
	ufmt.Printf("tick %d\npredicted fees %s / %s\nreal fees      %s / %s err=%v\n", t, owed(b0, a0, L), owed(b1, a1, L), r0, r1, err)

	// Remove the control: does the shadow keep the range readable?
	position.DecreaseLiquidity(cross(cur), ctl, L, "0", "0", dl)
	i, _ := pool.GetTickInitialized(pp, -600)
	ufmt.Printf("control removed, shadow alive: tick readable %t\n", i)
	position.DecreaseLiquidity(cross(cur), sh, sl, "0", "0", dl)
	i, _ = pool.GetTickInitialized(pp, -600)
	_, e := pool.GetTickFeeGrowthOutside0X128(pp, -600)
	ufmt.Printf("shadow removed too: tick readable %t err=%v\n", i, e)
}

// Output:
// control #2 L=1691874990, shadow #3 L=33837
// tick 231
// predicted fees 211805 / 266173
// real fees      211805 / 266173 err=<nil>
// control removed, shadow alive: tick readable true
// shadow removed too: tick readable false err=tick -600 not found
