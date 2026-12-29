## A failed step shows what was typed, not Error(...) text (#106)

- When a calculation step fails, such as `_%i`, `x%i` or `2*Sum`, the typed expression is shown instead of internal `Error(...)` text.

## Compute Engine 0.238.0-sumeral.6: roots of x^4 = -8 and x^12 = -32 (#105)

- The app runs on the `0.238.0-sumeral.6` Compute Engine build from our fork.
- `solve(x^4 = -8, x)` shows four distinct roots, `2^(1/4)` times `1 + i`, `1 - i`, `-1 + i` and `-1 - i`, where it showed `2^(1/4)` and `-2^(1/4)` twice each, which are not roots, and no imaginary ones.
- `solve(x^8 = 8, x)` and `solve(x^8 = 64, x)` show eight distinct roots, each of which raises to 8 or 64, where they showed two values that are not roots twice each, in place of four roots.
- `solve(x^12 = -32, x)` shows twelve distinct roots, each of which raises to -32, where it showed `1/2^(1/12)` and `-(1/2^(1/12))` twice each, values that are not roots, in place of four roots.

## Values too large to compare are refused, not called equal

- `9^9^9 = 9^9^8`, `2^2000 = 2^2001`, `200! = 201!` and `exp(1000) = exp(1001)` no longer say `true`: both sides are too large for a number, so they are refused with "too large or infinite to compare" and a hint, the same for `solve` and for units, complex values and matrices such as `2^2000 km = 2^2001 km` and `[2^2000] = [2^2001]`.
- `1/0 = 2/0` is refused the same way, while `1/0 = 1/0`, `2^2000 = 2^2000` and `Infinity*2 = Infinity` keep their answers, and `2^2000 = -2^2000` and `9^9^9 = 1` stay `false`.

## × and ÷ are read as * and / (#96)

- Typed `×` and `÷` work as `*` and `/`, so `2×3` gives 6 and `6÷3` gives 2, in the calculator, its typeset input and preview, and on the Graph tab.
- A `×` or `÷` inside a string or a comment is left as typed.

## Compute Engine 0.237.0-sumeral.3: faster limits (#93)

- The app runs on the `0.237.0-sumeral.3` Compute Engine build from our fork.
- Some limits at infinity are found faster, so they run out of time less often, and some wrong ones are fixed.
- `limit(x*(pi/2-atan(x)),x,Infinity)` and `limit(atan(x)^x,x,Infinity)` still answer.

## Negative roots of odd powers are all shown (#93)

- `solve(x^3=[-3],x)` shows the three cube roots of -3, `-3^(1/3)` and two complex roots, where it showed the real root twice and missed the third.
- The same holds for a negative right side in a matrix or as a symbol, such as `x^5=[-3]` and `sqrt(1)=pi+aa^3`, and for a negative quotient or power such as `x^3=(2-pi)/pi` and `x^5=(1-pi)^3`: every shown root typed back is a root, and no two are equal.
- The same holds when the negative value comes from a math.js function Compute Engine does not know, such as `x^3=-cbrt(2)`, `x^3=[-log2(5)]` and `x^5=-gamma(2)`, which now show all their roots, and so do `x^3=-1.5*erf(2)`, `x^3=sin(4)*cbrt(2)` and `x^3=sin(4)*gamma(3)/pi`.
- Roots of negative sine and cosine sides, such as `x^3=sin(10/9*pi)` and `x^5=sin(4)`, now type back into the calculator without "Maximum call stack size exceeded".

## Uppercase base prefixes read as lowercase (#92)

- `0XFF` shows `255`, `0O17` shows `15` and `0B101` shows `5`, the same as their lowercase forms, also in expressions, definitions, equations, matrices, calls and typed graph curves (`x+0XF` plots `x+15`).
- A bad uppercase prefix gives the same error with a hint as the lowercase one, where `0XG` and `0X` gave `0` before.

## Compute Engine 0.237.0-sumeral.2: limits answer again (#91)

- The app runs on the `0.237.0-sumeral.2` Compute Engine build from our fork, which adds the fix from cortex-js/compute-engine #728 on top of `0.237.0-sumeral.1`.
- `limit(x*(pi/2-atan(x)),x,Infinity)` shows `1` again, and `limit(atan(x)^x,x,Infinity)` shows `Infinity` again, where both said "Can't find the limit" in `0.237.0-sumeral.1`.

## Compute Engine 0.237.0-sumeral.1: factor, solve and limit results (#90)

- The app runs on Compute Engine 0.237.0 with our fixes on top, as the `0.237.0-sumeral.1` build from our fork. The fixes from cortex-js/compute-engine #726 and #727 are in it until they ship upstream.
- `factor` factors more: `factor(x^2+(a+1)*x+a)` shows `(a + x) * (x + 1)`, where it showed the input unchanged, and `factor(a*b+a+b+1)` shows `(a + 1) * (b + 1)`.
- `solve(x^2+a*x=0,x)` gives both roots for every sign of `a`, written with a square root: `1/2 * (-a + sqrt(a^2))` and `1/2 * (-a - sqrt(a^2))`. For a negative `a` it gave only `-a` twice, so the root 0 was missing.
- `solve((x^2-a^2)/(x-a)=0,x)` shows `x = -a`, where it said "Can't solve for x". `-a` is a solution for every `a` except 0, where the equation has no value.
- `solve(x^(-1/3)=2,x)` shows `x = 1/8` and `solve(1/x^(1/5)=2,x)` shows `x = 1/32`, as they still do.
- `solve(x*exp(x)=1,x)` shows `x = LambertW(1)`, where it said "Can't solve for x".
- `limit((1+x)^(1/x),x,0)` shows `e`, where it said "Can't find the limit". `limit(tan(x)/x,x,Infinity)` now says "Can't find the limit", where it showed 0, since that limit does not exist.
- `limit((1+a/x)^x,x,Infinity)` shows `e^a`, where it said "Can't find the limit".
- `limit(sqrt(x+sqrt(x))-sqrt(x),x,Infinity)` shows `1/2`, where it showed 0.
- `limit(sqrt(x^2+x)-x,x,Infinity)` still shows `1/2`.
- Two limits are refused now, where they gave a value before: `limit(x*(pi/2-atan(x)),x,Infinity)` says "Can't find the limit", where it gave 1, and `limit(atan(x)^x,x,Infinity)` says the same, where it gave Infinity.
- `sin(cos(2))` no longer fails with "Maximum call stack size exceeded". It shows `sin(cos(2))`, with the numeric value -0.40423915385227.
- `sin(x)/cos(x)` shows `tan(x)`. `0^0` shows `1`, where it showed `Indeterminate`.
- `simplify((a^2-b^2)/(a-b))` shows `a + b`.
- `log10(x)` shows `log(x, 10)`, where it showed `log(x)`, and its TeX has `\log_{10}`. Base 10 is kept in `f(x)=log10(x)+1`, `integrate(x*log10(x),x)` and `20*log10(P/P0)`.
- `0/0` shows `NaN`, where it showed `Indeterminate`, and its TeX is `\operatorname{NaN}`.
- `integrate(1/sqrt(x^2-1), x)` now shows `log(x + sqrt(x^2 - 1))`, which math.js reads back and which differs from `acosh(x)` by a constant for x > 1, where it showed `acosh(x)`.
- Conditional roots keep their condition: `solve(sqrt(x)=a,x)` shows `x = a^2 {0 <= a}`, and the roots of `solve(sin(x)=a,x)` show `arcsin(a)` with their conditions, not an internal `If` head.
- A rational or complex coefficient beside an unknown function keeps its number form: `foo(x)+log10(x)/3` shows `1/3 * log(x, 10) + foo(x)`.
- An equation with one complex root, such as `x*2 = sqrt(3)*i`, now stores `x` for later input, where it did not before.

## Matrix solution sets read back exactly (#89)

- A solution set of matrices or vectors typed back keeps its roots: `x^2 = [2, 3; 5, 7]` keeps `sqrt(2)`, where it showed 1.4142135623731.

## Fractions round correctly in the last digit (#88)

- The numeric value of plain fraction arithmetic is rounded from the exact value: `371989872616/634` shows 586734814.85174, where it showed 586734814.85173. `mod(4.35*100, 1)` shows 0, where it showed -5.6843418860808e-14.

## Broken binary, hex and octal numbers explain themselves (#87)

- `0b`, `0x`, `0o`, a digit outside the base as in `0b2`, and a bit size that does not fit as in `0b1i` show a message naming the number, with a hint, where they showed an internal error. So does `number("abc")`.

## Whole numbers past 2^53 stay exact in mod, gcd, lcm and combinations (#86)

- `mod`, `gcd`, `lcm` and `combinations` of whole numbers past 2^53 are computed exactly: `9007199254740993 mod 2` is 1 and `gcd(9007199254740993, 3)` is 3, where they gave 0 and 1. `10^30 mod 7` is 1 and `combinations(60, 30) mod 1000` is 424, where it gave 0 and 464.
- A quotient past 2^53 that does not end is shown as a fraction: `10^20/3` is 100000000000000000000/3, where it showed an approximation, and `gcd(9007199254740993, 3)/7` is 3/7, where it showed 1/7.
- `ans` and a definition of a call of mod, gcd, lcm or combinations hold its exact digits or n/d at any size: `(-7) mod 10^20` leaves `ans` as 99999999999999999993, and `lcm(9007199254740993, 2)` leaves `ans` as 18014398509481986. Naming `ans` in later input still reads it as a double past 2^53, so `ans * 1` shows 18014398509481984. A quotient whose numerator or denominator is past the double range is stored as a decimal of about 20 significant digits, so `ans + 0` after `combinations(500, 100)*0.21^100*0.79^400` reads as a number, where it gave Indeterminate. Other results hold their digits when whole and n/d when the numerator and denominator are within 2^53, so `ans` after `9007199254740993 mod 2` is 1. Past that they keep the text they had.
- `mod` keeps the sign of its divisor, so `9007199254740993 mod -2` is -1.
- A difference that is exactly a power of ten past 2^53 shows all its digits: `-999999999999999999999999999991 - 9` is -1000000000000000000000000000000, where it showed -1e+30. A typed exponent, as in `6.022e23`, is kept as typed.
- `isPrime(2.5)` is false, where it was true. `isPrime` of a whole number at or above 2^53 is refused with an error, where it answered from a rounded number.

## Hyperbolic and reciprocal functions work in calculus and solve (#85)

- `diff` differentiates `sinh`, `cosh`, `tanh`, `asinh`, `sec`, `csc` and `cot` in radians: `diff(sinh(x), x)` shows `cosh(x)`, where it refused.
- `integrate` finds `sinh`, `cosh` and `tanh`: `integrate(sinh(x), x)` shows `cosh(x)`, `integrate(cosh(x), x)` shows `sinh(x)` and `integrate(tanh(x), x)` shows `log(cosh(x))`.
- `limit(sinh(x)/x, x, 0)` shows 1.
- `solve` finds roots where it showed "sinh is not a function": `solve(sinh(x)=1, x)` shows `x = asinh(1)`, `solve(cosh(x)=2, x)` shows `acosh(2)` and `-acosh(2)`, and `solve(sec(x)=2, x)` shows `1/3 * pi` and `-1/3 * pi` in radians.
- `sec`, `csc` and `cot` are read as 1/cos, 1/sin and 1/tan in radians. Degree mode is unchanged.
- `expand`, `factor` and `simplify` keep these calls as values instead of echoing them: `factor(sinh(x)^2-1)` shows `(sinh(x) - 1) * (sinh(x) + 1)`, and `simplify(sec(0))` shows 1.
- `hypot` takes two or more numbers: `simplify(hypot(3, 4))` shows 5 and `simplify(hypot(3, 4, 12))` shows 13.
- `integrate(1/sqrt(x^2-1), x)` shows `acosh(x)` and `integrate(1/sqrt(x^2+1), x)` shows `asinh(x)`, which math.js reads back.
- Not changed: `cbrt` and `sign` work as they did before, and `integrate(sec(x)^2, x)` and `diff` of `hypot` are still refused.

## Invalid calls are errors, not echoes (#83)

- A call the calculator's math.js refuses shows its error, where it echoed the call back as a result with no value: `ones(-1)`, `identity(0)`, `factorial(-1)`, `combinations(2,3)` and `nthRoot(-8,0)` now show their error and do not become `ans`. The same goes for `x + ones(-1)`, where the free `x` used to hide the refusal.
- Free names still stay symbolic: `x+1`, `sqrt(x)` and `foo(x)` show as before, and so do units and user functions.
- `simplify(expr)` is a calculus command. With no name in it, it gives the plain result the input gives as typed: `simplify(2+3)` shows 5, `simplify((-8)^(1/3))` shows its principal value 1 + 1.73i, `simplify(combinations(5,2))` shows 10 and `simplify(ones(-1))` is refused. With a name it simplifies as Compute Engine does, so `simplify(x+x)` shows 2x, and a call Compute Engine does not know, such as `simplify(sinh(x)+sinh(x))`, stays a term. A number-only call beside a name is still refused, as `simplify(x+ones(-1))` is. `simplify` shows its value as you type, as `simplify(3 cm)` and `simplify(M)` do.
- `3 mod i`, `sqrt()`, `sin()` and `e()` show a readable error, where they showed Error(...) text as their result. `e()` and `pi()` say a constant takes no brackets.
- `20% of "abc" + 80` keeps its message about text, where math.js's own text showed.
- `fraction(pi,2)`, `sin(fraction(1,3))` and `bignumber(2)*pi` keep their value, and their numeric value now shows as `(pi)/(2)` does, where it showed none for pi.

## A percent after a power binds to its exponent (#82)

- A percent right after `^` applies to the exponent, not to the whole power: `2^10%` is 2^(10%) = 1.0717734625363, where it gave 10.24 as (2^10)%.
- It holds for a number (`2^10.%`), a bracket (`2^(10)%`), a name (`2^x%`), a call (`2^sqrt(100)%`) or a factorial (`2^5!%`), with or without a sign, and inside brackets too: `2^(2^10%)%` is 2^((2^(10%))%).
- A name before a bracket that is a product, such as `2^x(3)%` with x a value, is still read as before.
- Unchanged: a percent sign followed by an operand is still a modulo, so `2^10 % 3` is 1, `2^x % 3` and `2^(10) % 3` too; `N% of`, `N% off`, `a + 10%` and `(2^n)%` keep their values.

## A bare unit in a sum counts as one (#81)

- A unit with no count in a sum or difference counts as one of it, for `@m` and the longer names alike: `@m + 1 km` and `1 km + @m` show 1.001 km, where they showed an internal error text. `@m - 1 km` shows -999 @m, `-@m + 1 km` shows 999 @m, and `(@m) + 1 km` works too.
- A sum of two bare units works: `@m + @m` shows 2 @m, and `mile + 1 km` shows 1.6213711922373 mile, where they showed the same error text.
- Compound bare units count as one too: `km/hour + 1 km/hour` shows 2 km / hour, and `@m^2 + 1 @m^2` shows 2 @m^2. An equation with a bare unit on a side works too: `@m + 1 km = 1001 @m` is true, where it showed the same error text.
- Signs and brackets around a bare unit count as well: `(-@m) + 1 km`, `--@m + 1 km` and `+@m + 1 km` work.
- Unchanged: a sum of different kinds, such as `@m + 1 kg`, still errors, now with "Units do not match", and `5 cm to m` and `x to km` keep their results.

## ln has a numeric value (#80)

- `ln(2)`, `ln(e)` and `e^(ln(3))` show their numeric value, `0.69314718055995`, `1` and `3`, where they showed no numeric value. `ln(2)` now matches `log(2)` in calculate, preview, plot, stored functions and degree mode.
- `ln` takes a base as `log` does: `ln(8, 2)` shows 3, where it showed no numeric value, and a plot of `ln(x, 2)` draws its curve.
- `ln([1,2])` and `ln(5 cm)` say that ln does not take a list or a unit, where they named log.
- A stored root such as `x+2 = log(3)` now stores `x = -2 + log(3)`, where it stored nothing.
- A function you saved as `ln(x) = 2x` still works, and `ln(x) = 1` solves as `log(x) = 1` does.

## Whole numbers keep every digit (#78)

- Typed number arithmetic whose value or a step passes 2^53 shows its exact value in the symbolic result and its TeX: `9007199254740993 + 0` shows 9007199254740993, where it showed 9007199254740992, and `1000000000000000000001 - 1000000000000000000000` shows 1.
- Its numeric value is exact too: `(2^60+1)-2^60` shows 1, where it showed 0, and `(2^60+1)-2^60+0.5` shows 1.5, where it showed 0.5. A numeric value that was already exact stays as it was, so `2.5*1e20` still shows 250000000000000000000.
- A decimal part is kept: `1e25+0.5` shows 10000000000000000000000000.5, `1e20+0.123456789` shows 100000000000000000000.123456789, and `9007199254740993/2` shows 4503599627370496.5.
- A quotient that does not end, such as `9007199254740993/7`, keeps the approximation it had. So do results that were already exact, such as `6.022e23`, `2^100` and non-integer physics formulas.
- Unchanged: stored definitions and `ans`, so `x = 9007199254740993 + 0` and `ans` keep the text they had and are still rounded when read back into later input. Names, functions other than `fraction`, units, `sqrt`, `sin`, `pi` and lists are unchanged too.
- `10^400` shows 1e+400 in numeric, where it showed Infinity. `1e400` shows its 401 exact digits, where it showed Infinity.

## Exact true or false for number equations (#77)

- An equation with no unknown whose sides are only number literals in plain arithmetic (decimals, exponent notation, `+ - * /`, brackets, integer powers, `fraction()`) is compared by the digits typed. `1e-20 = 2e-20`, `1000000000000000 = 1000000000000001` and `12345678901234567890 = 12345678901234567891` now show false, where before they showed true.
- `0.1+0.2 = 0.3` and `1/3*3 = 1` stay true, but `3*0.1 = 0.30000000000000004` and `1/3 = 0.3333333333333333` now show false, where before they showed true.
- Equations with a name in them, such as a stored variable, `ans` or a function, compare as before, and so do `sqrt`, `pi`, units, complex numbers and lists.
- A number with more than 2000 digits, or a sum or power whose digits pass the budget for one equation, compares as before rather than exactly.

## A name before a bracket is a product (#76)

- A name before a bracket is a product when the name is a value, so `x(x+1)` reads as `x*(x+1)` where it showed an internal error text, and `a(a-1)` with `a = 3` gives `6` where it showed `a(2)`.
- A unit or a constant before a bracket is a product too: `cm(2)`, `pi(2)` and `e(2)`.
- A number before such a name is a product of all three, so `2x(x+1)` reads as `2x*(x+1)`, and `x(x)^2` is `x*x^2`.
- A name the calculator reads as a function still calls: `sqrt(4)`, `ln(x)`, `solve(...)`, and a function you define or store, such as `f(5)` with `f` unused.
- A function definition keeps defining: `y(x) = 2` stays a definition even where `y` is a defined value.
- A name in a longer name is read whole: `ax(x)` stays a call of `ax`.

## Solve equations with fractions (#74)

- An equation with `fraction`, such as `x+fraction(1,3)=1`, now solves: it gives `x = 2/3`, where before it said "Can't solve for x".
- A solved fraction equation stores its value like the same equation with `/`, so `x+fraction(1,3)=1` stores `x` as `2 / 3`.
- `integrate` accepts `fraction` and `bignumber` in its integrand and bounds, such as `integrate(fraction(1,3) x, x)`, where before it found no integral.
- A fraction power of a negative number, such as `(-8)^fraction(1,3)`, gives the same value as `(-8)^(1/3)`, where before it showed a real root that disagreed with the numeric value.

## Exact y at sharp minima and maxima (#72)

- Sharp minima and maxima at short decimals, such as the foot of `1+abs(x-2.5)^(1/5)` at `x = 2.5`, are marked at their exact position and value; other sharp turns are marked as close as floating point allows, where `1+abs(x)^(1/5)` was marked at `1.0085` instead of `1`.

## Stable eigenvectors (#71)

- `eigs` of a non-symmetric matrix gives the same eigenvectors on every read: `ans` and `A = eigs(B)` no longer change sign or basis between reads.
- A complex eigenvector keeps the same phase each time it is calculated, so the result reads back the same.

## Comments in recalled inputs and quoted text (#70)

- A recalled input pastes without its comments: `2+3 # x = 4` recalled after `2` gives `2*(2+3)`, where before the closing bracket was left inside the comment.
- A definition recalled after a line ending in a comment starts on the next line, so `2 # c` then `a = 2` keeps `a = 2` as a statement, where before it was all comment.
- A recalled body after a line ending in a comment also starts on the next line.
- Text typed with the caret inside a comment stays inside that comment.
- An error at the end of an input with a trailing comment reports the same position as without it: `2+ # c` points at 2, as `2+` does.
- A single-quoted string is text as a double-quoted one is: `'a=b'`, `'a;b'` and `'a#b'` no longer make an equation, split a line or start a comment. A quote after a value is still transpose, as in `A'`.

## Comments never change a calculation (#69)

- A comment after `#` no longer changes a result: `2+3 # x = 4` gives 5, where before it gave false.
- An `=` in a comment no longer makes a definition or an equation: `a = 2 # b = 3` defines a as 2, where before it was refused with "Only one "=" allowed". The same goes for `x+1 = 3 # y = 2`, `f(x) = x # y = 2` and `a = 2; a*3 # c = 1`.
- A comment with a `;`, a bracket or `solve(` in it no longer splits statements, closes brackets or runs a command in the preview.
- A line with only a comment, such as `# a = 2`, says "Nothing to calculate", as an empty line does.
- Plotting `x^2 # a = 1` plots the curve, where before it was refused as an equation.
- A comment on a line inside brackets is read as the line break it is, so `(20% # c` then ` of 50)` gives 10, where before it gave `mod(20, 50*of)`. The same goes for `diff(x^2, # c` then `x)`, `solve(x^2=4, # v` then `x)` and `f(x # c` then `) = 2x`.
- A line with only a comment, such as `# note` above `2+3`, or `2; # c`, adds no error entry to the history, and a plot of a comment-only line is refused.
- A double quote with no closing quote no longer hides the statements after it: `"abc` with `2+3` on the next line gives its error and then 5.

## Degree-mode results and names (#68)

- In degree mode, a variable or parameter named like a trigonometric function, such as `sin = 2`, no longer changes a call to it: `sin(30)` is 1/2, where before it was computed in radians. A user function of that name still keeps its call, such as `arcsin(x) = 7*x`.
- A radian call on a parameter named `sin`, as in `f(a, sin) = max(a, sin) + sin_rad(a)`, now shows `sin_rad(a)`, so typing the result back gives radians.
- Results with arccot, arcsec, arccsc and atan2 are written acot, asec, acsc and atan2, so `acot(y)` in degree mode gives `180acot_rad(y)/pi`, which reads back as its value.
- Defining a variable named with a trigonometric _rad or _deg suffix, such as `sin_rad = 3`, now gives an error. `sin_rad(x) = 0.5` reads as the equation `sin(x) = 0.5`, and definitions made before keep working.
- A degree function passed as a callback, such as `acot` in `map([y, 1], acot)`, is shown with the degree subscript, as the other degree functions are.

## Radian callbacks read back in degree mode (#66)

- In degree mode, a radian function passed as a callback, such as `map([y, 60], sin_rad)`, now shows with `_rad` in its result and a rad subscript in its display, so typing it back gives the same radian values. Before, `map([y, 60], sin)` came back read in degrees.
- Pasting a radian result or definition in degree mode keeps its callbacks in radians too.

## Curves with fractions and big numbers draw (#67)

- Curves such as `fraction(1,3) x`, `bignumber(2) x` and `bignumber(2) sin(x)` now draw, where before they were left out of the graph.
- A fraction or big number inside a curve, or a stored one used in it, now gives a value at every x on the graph, instead of failing at x values such as 0.1+0.2 or pi.
- A fraction of x, such as `fraction(x, 2)`, now plots as `x/2`.

## Fractions and big numbers read back (#64)

- A fraction shows as `1/3` or `-7/3`, and a whole one as `2`, so tapping a result such as `1/3` gives the fraction back instead of `0.(3)`, which read back as 0.
- Fractions in matrices, lists and records show the same way.
- A big number that is not whole shows 14 significant digits with no trailing zeros, so `2/3` shows `0.66666666666667` instead of 64 digits. A whole big number on its own shows every digit.

## Expression results read back in degrees (#65)

- In degree mode, results such as `acos(1/3)`, `sin(y)` or `integrate(cos(x), x)` now show their radian functions with a small rad subscript, so these examples typed back give the same value. Before, `acos(1/3)` came back as 4041 instead of 70.5.
- Results in radian mode, and results with a wrong number of arguments, show as they did.

## Radian calls keep their subscript in degree results (#63)

- In degree mode a result that uses a radian function, such as `2x = acos(1/3)` or `cos(x) = 1/3`, now shows it with a small rad subscript, as in `90 cos^-1_rad(1/3)/pi`, so typing it back with `_rad` does not convert it twice.
- Results in radian mode, and results with no radian function, show as they did.

## Graph on small phone screens (#62)

- With the keyboard open or the phone held sideways, the graph has more room: panel spacing is tighter and the pending key hint stays on one line that scrolls sideways.
- A phone held sideways shows the maths keys in one row.
- The point readout is narrower, so it covers less of the graph.
- With the keyboard open, the list of curves no longer runs under the Reset button.

## Solution sets read back (#60)

- A solution shown as `x in {2, -2}` can be typed back in, with or without a comment after it, and gives the same set. Its values are evaluated like any input, and nothing is stored.
- Roots such as `sqrt(2)`, `2i` and decimals read back as shown, and so do degree solutions such as `cos(x) = 1/3`. An empty set, a missing value, or a value with an `=` or braces says what to write instead.

## Degrees or radians (#59)

- `sin(30)` is the sine of 30 radians, as before. A switch on the Calc and Graph tabs, and a row in Settings, reads sin, cos, tan, sec, csc, cot and their inverses in degrees instead: `sin(30)` is 0.5, and `asin(0.5)` is 30.
- In degree mode `sin(30 deg)` and `sin(pi rad)` still mean what their units say.
- Results, variables, functions and `ans` keep their meaning when the switch changes: a definition or result typed in degrees stays in degrees, and a plotted result stays in radians.
- A curve you typed follows the switch and redraws when it changes. A curve from a calculation does not.
- The input echo shows degree functions with a degree subscript, such as sin with a subscript deg.

## Factor and expand (#58)

- `factor(x^2-1)` gives `(x - 1) * (x + 1)`, and `factor(x^2-0.25)` gives `(x - 0.5) * (x + 0.5)`.
- `expand((x+1)^3)` multiplies out to `x^3 + 3x^2 + 3x + 1`, and `expand((x+1)^2)` gives `x^2 + 2x + 1`.
- Both use x when it is written, and otherwise the one unknown. Several names are fine, such as `factor(a*x+a*y)` (`a * (x + y)`) and `factor(a^2-b^2)`.
- A polynomial that does not factor, such as `factor(x^2+1)`, is shown as it is. Some factorable ones are too, such as `factor(a^3-b^3)`, `factor(x^2+3x*y+2y^2)` and `factor(pi*x+pi)`.
- `factor(0.5x^2-0.5)` gives `0.5 * (x - 1) * (x + 1)`, and a decimal root is rounded to 14 digits, as in `factor(x^2-0.2)`.
- `factor(0*x)` is 0.
- An expression with no variable, such as `factor(60)` or `expand((2+3)^2)`, gives an error with an example instead of repeating the input. Lists and units are refused.
- An expansion or factoring too large to show, such as `expand((x+1)^1000)`, is refused with a hint, rather than left to block the page.
- A function you define with the same name, such as `factor(a) = a^2`, is still called as before.
- The result is stored in `ans` and reads back as input.

## Percent of (#55)

- `20% of 80` is 16, the same as `20/100 * 80`: `X% of Y` takes X percent of Y, and works in sums, brackets and units, such as `20% of 80 + 5` (21), `50% of (2+2)` (2) and `20% of 80 @m` (16 m).
- `X% off Y` takes X percent off Y, such as `15% off 49.90` (42.415).
- `of` and `off` after a percent with no number after them show an error with a hint, instead of a wrong result. `off` needs a plain number before the `%`.
- If a variable, function or parameter named `of` or `off` is defined, `7 % of` is still a modulo, and so is `7 % of - 1` or `7 % of(3)` when a sign or bracket follows the name. `20% of 80` still works.
- A list can follow, such as `20% of [1,2]` (0.2 and 0.4), and a minus in front of a discount in a list is part of it: `[-20% off 100, 5]` is `[120, 5]`.
- `of` and `off` stay ordinary names everywhere else, such as `20 mod of`.
- The percent is read when you type an input, on the Calc and Graph tabs and in previews, so stored results and saved definitions read back as before.

## Readable eigs results (#54)

- `eigs` shows its eigenvalues and their eigenvectors, such as `{values: [1, 3], eigenvectors: [...]}` for `eigs([2,1;1,2])`, instead of `[object Object]`.
- Other results made of several parts, such as `lup`, `qr` and `schur`, show each part the same way, with its labels. The shown text reads back as input.
- A list of records, such as `eigs(...).eigenvectors`, is bracketed, so it reads back as input.
- Record keys that are not plain names are quoted, so they read back.
- Saved results stored as `[object Object]` load blank instead.

## Cleaner decimal results (#53)

- Results show at most 14 significant digits, with no trailing zeros: `0.1+0.2` shows `0.3` and `1.1*3` shows `3.3`, with no float noise. Cubic roots print 14 digits each, so they fit a phone screen.
- The ≈ approximation beside a Compute Engine result shows 12 significant digits, and is not shown when it prints the same as the exact result.
- Exact results keep every digit they had, such as `2^100`, `170!` and `10^400`. Complex values round their real and imaginary parts apart, so a small imaginary part is kept.
- Results in the history from before this change keep the digits they were shown with.

## Switch graph details on and off (#52)

- A Show control on the Graph tab turns the marked points, the tangent line and the shading of integrals on and off, each on its own. All are on by default, and the choice is remembered.
- With the points off, nothing is marked, a tap on a zero places an ordinary point, and Shift+Left and Shift+Right do nothing. A selected point becomes an ordinary point, named by its curve, when the points go off.
- With the tangent off, the line is not drawn, and the slope still shows in the point's label. With the shading off, the areas are not drawn, and they come back as they were when it is turned on again.

## Integral areas and solve roots on the graph (#51)

- Plotting a definite integral from the Calc tab shades the area between its curve and the x axis, from the lower to the upper bound, in the curve's colour and translucent so the grid shows through. Reversed bounds shade the same region, and infinite bounds shade to the edge of the view.
- The shade follows zoom, pan and sliders, and has gaps where the curve is undefined, such as at a pole. It is saved with its curve and removed with it; plotting the same curve from another integral moves the shade. An indefinite integral has none.
- Plotting a solve brings its real roots into view, zooming out or panning only as far as they need. Its zeros and intersections are marked as before. A root with no number, or one that is not real, is not brought into view.

## Zeros, extrema and intersections on the graph (#50)

- The Graph tab marks the zeros, minima and maxima of each plotted curve, and the points where two curves meet, within the visible range.
- Tap a mark to place the point on it, with its label naming the kind and the curves, such as `Zero of x^2`, and its x and y. Shift+Left and Shift+Right step to the previous and next mark from the keyboard.
- Poles and jumps, such as `1/x`, `tan(x)`, `floor(x)` and `sign(x)`, are not marked, and a flat stretch gives no marks. Identical curves do not meet.
- A curve too dense to read in view, such as `sin(50x)` zoomed out, shows no marks rather than clutter.
- The marks follow zoom, pan and sliders once the view has settled.

## Smaller formulas in the history (#49)

- Formulas in the history, typed input and results alike, are smaller, so they sit with the rest of the panel instead of dominating it.
- On touch screens, history rows are shorter: each row's tap area is 44px tall without the extra space it had before, so more of the history fits on screen and the rows still do not overlap.

## Echoed results keep their brackets (#48)

- An echoed result keeps the brackets its grouping needs: `x / 1 / (2 @m)` stays `x / 1 / (2 @m)` instead of `x / 1 / 2 @m`, which read back as `x / (1 / 2 @m)`.
- A sum in a sum keeps its brackets: `(1 @m)^2 + (1 @m + aa)` is echoed as typed, and no longer echoes as a sum that is refused with `Units do not match` when read back.
- A name before a number in a product is written with `*`, as in `aa 75 @m` echoed as `aa * 75 * @m`, since a name before a number reads as a function call.
- `2 @m` alone is still written `2 @m`.

## Clearer errors (#47)

- A refused input says what is wrong and what to write: text and `true`/`false` are not values (write a number, name or unit), an empty input asks for an expression, and `3 cm + 2` says that a number and a unit can't be added, with `3 cm + 2 cm` to write.
- `5 @m to 2` asks for a unit to convert to, a matrix whose sizes do not fit gets a size hint, and `1 @m = sqrt(1 @m) * sqrt(pi)` asks for both sides in the same unit.
- An error with no known cause gets no hint, instead of the generic syntax hint.
- A matrix that holds a root, such as the limit of `[sqrt(sqrt(aa))/2, 1; 1, 1]`, is written as a power, so its text reads back as the same matrix.

## Units and variables typeset after SI / ISO 80000 (#46)

- Units are upright, and variables and unknown names are italic, in the history, the live preview, command results, solutions and stored variables.
- A product of unknown names is never glued: `4Bit*8Byte` shows as 32 · Bit · Byte, with a middle dot between the names.
- A number and a longer name, such as `2 speed`, are separated by a thin space, as a number and a unit are; a number still joins a single letter, as in `2x`, and a subscript stays a subscript, as in `x_1`, `x_max` and `theta_1`.
- A product of names is written flat: `2 a b` and `x^2 y` no longer glue their names together.
- A result's plain text reads back as the same result: `2^(1/3)` and `x^(1/3)` are written as powers, not `root(3)(x)`, `abs(foo)` as `abs(foo)`, and `ln(x)` as `log(x)`, which math.js reads as the natural log.
- `0/0`, `1/0`, `arcsin` and `arctan` typeset as Compute Engine writes them, so `arcsin(x)` is a function, not a product of names.
- An unknown name written in another case than a unit gets a hint with the corrected input, such as `Bit` for `bit`, only when exactly one unit of three letters or more matches it, so `2 KB` and `2 Nm` get no hint.
- Units run together get a hint with each unit as a word of three letters or more: `4Bit*8Byte` hints at `4 bit * 8 byte`, and `32 BitByte` at `32 bit byte`. An ordinary name such as `drag`, `lift` or `mint` gets no hint.

## Functions can't be used as values (#45)

- A user function is called, not used as a value: `a/f`, `f+1`, `f*f`, `k = f+1` and `f+1 = 3` are refused with `f is a function, not a value`, and the hint shows the call to write, such as `f(x)`. Before, `f+1 = 3` solved to `f = 2`.
- The refusal covers definitions, function bodies (a parameter named like a function shadows it), equations and plotted curves, as the CAS commands already did.
- A bare `f` still shows the function, `f(2)` still calls it, and a function passed as the callback to `map`, `filter`, `sort`, `forEach` or `mapSlices` is still accepted.

## Single-letter units are written with @ (#44)

- A single-letter unit is written with `@`: `3 @m`, `10 km/@h`, `@m/@s^2`, `90 min to @h`. Longer units such as `cm`, `kg` and `min` are unchanged.
- **Breaking:** a bare letter is always a variable, so `m`, `s`, `h` and the other one-letter units no longer mean the unit: `3m` is three times `m`, and `solve(2x+a=4b, a)` now gives `a = 4b - 2x` instead of refusing the units.
- `3m` with no value for `m` shows its symbolic form with the hint `Did you mean 3 @m?`.
- A `@` on anything that is not a single-letter unit is an error that says what to write, such as `@cm` (write `cm`) or `@x` (not a unit).
- Results, `ans` and stored variables write a unit with `@`, so they read back as the same unit; a unit is shown upright without the `@`.
- Values saved before this change are converted once on load: a bare letter that was a unit becomes `@` in saved variables, functions and `ans`. A function's parameter, and a variable that a function body uses, keep their meaning.
- A recalled input from before this change keeps its bare letters, so `3m` now means three times the variable `m`; write `3 @m` for the unit.
- The save is kept under a new storage key, and the older key is left as it was, so an older version of the app still finds its data.
- Completion offers the single-letter units with `@`, such as `@m`.

## Tangent at the selected point (#43)

- A selected point on the Graph tab has its curve's tangent drawn through it: a dashed line in the curve's colour, across the whole plot.
- The tangent follows the point as it is tapped, dragged, moved with the arrow keys or typed in, and as the view is panned or zoomed; it goes when the point is removed.
- No tangent is drawn where the curve has no slope, such as the corner of `abs(x)` or a jump in `floor(x)`.

## Plot a command result (#42)

- A result of `diff`, `integrate`, `limit` or `solve` has a Plot button beside it on the Calc tab.
- Tapping it plots the result's curves on the Graph tab and shows the Graph tab: `diff(x^2)` plots `x^2` and `2x`, `integrate(x^2)` plots `x^2` and its antiderivative, and `solve(x^2 = 4)` plots `x^2` and `4`.
- A command in another variable is plotted in x, so `diff(t^2, t)` plots `x^2` and `2x`.
- A curve already on the Graph is not added again.
- A curve that needs a name with no value, or that the graph cannot draw, gets no button, and a result that has no such curves gets none at all.

## Tidier spacing and italics (#41)

- A unit is set apart from its number by a thin space, so `2 km` and `3 b` read as quantities, while `2x` keeps its number and name together.
- Variables are italic, and a multi-letter variable is italic as a whole, such as `speed`; units stay upright, so `x = 2/b` shows `b` in italics when `b` is a variable.
- A fraction loses the brackets around its parts, so `(x+1)/(x-1)` shows no brackets, and a power loses the brackets around its exponent, while the brackets around its base stay.
- Brackets you type around a number, such as `(5)`, are shown as typed.

## Commands keep x as their variable (#40)

- When `diff`, `integrate`, `limit` or `solve` is written with `x` and no variable, `x` is the variable even if `x` has a value, so `diff(x^2+1)` gives `2x`.
- `limit(sin(x)/x, 0)` and `solve(x^2 = 4)` work the same way when `x` has a value.
- `solve(y = x+1)` with `x` set to 4 solves for `y`, the one other name that has no value.
- `diff(a*x)`, `integrate(a*x)`, `limit(a*x, 2)` and `solve(a*x = 2)` now work without naming `x`.
- A unit-like letter refused beside `x` now suggests naming it, such as `diff(x*t, t)`.

## Cleaner formulas (#39)

- History and preview formulas are now full size, so fractions, integrals and limits are easier to read.
- Results from commands are written the way you would type them, such as `x^2/2 + x`.
- Sums inside integrals and limits are bracketed, so it is clear what the integral or limit covers.
- Inputs are no longer grey, all share one size, and have more room between rows.
- Fixed results with `e` or `i` no longer show as red code.

## Argument hint for commands (#38)

- On the Calc tab, put the cursor inside the brackets of `diff`, `integrate`, `limit` or `solve` and its arguments show above the key row, such as `integrate(expr, [var,] a, b)`.
- The argument the cursor is in stays highlighted, so it is clear what comes next.

## Derivatives, integrals, limits and solving (#37)

- On the Calc tab, `diff`, `integrate`, `limit` and `solve` work as typed commands, each on its own in the input: `diff(expr [, var])`, `integrate(expr [, var])`, `integrate(expr, [var,] a, b)`, `limit(expr, [var,] point)` (point may be `Infinity` or `-Infinity`), and `solve(lhs = rhs [, var])`.
- The variable may be left out when there is only one unknown. Naming it in `solve` lets the other unknowns stay as parameters.
- Unsupported input gives an error with a hint. `diff` of a list still gives math.js's differences.
- The CAS tab is removed. Its commands now go on the Calc tab.
- The Graph tab does not plot these commands yet.

## Graph point label keeps clear of the controls (#36)

- The point's label on the Graph tab no longer covers the curve chips, the zoom buttons, the x step menu or the message. It sits beside its dot on the side it had while that side is free, moves along the controls' edges when every side is taken, and covers the least when nothing is free. On a phone at 360x640 the label is too wide to clear every control with a high or low point, so it may cover one of them; it never covers the point.
- The label is measured again as its size changes, and the controls are measured again as they grow, so the label stays clear after an error message appears.
- With a fixed x step, a tap or a drag on the curve lands on a multiple of the step that the curve is drawn at, the nearest one; a point is never dropped where the curve is not drawn. Where no such multiple is near, a tap leaves the point as it was.
- Choosing a fixed step moves a point already placed onto its nearest drawn multiple at once, and the view pans only as far as needed to show it. Where no such multiple is near, the point stays off the grid. Auto leaves the point where it is.

## Steadier preview while typing (#35)

- While you type on the Calc tab, the last result stays on screen until the next one is ready, so the line no longer jumps with each key. It clears at once when the input is emptied, on Enter, when a variable it used changes, or when typing moves to something unrelated, such as `"hello`.
- An input still being typed shows with an empty box where the rest goes, so `a=b/`, `2+`, `2^`, `*2`, `sqrt(`, `f(1,`, `[1,2;` and `10 km to` all typeset as you type. A bracket left open shows as closed. Nothing is solved or shown as a result.
- A bare number, an unknown name, a unit or word not yet known such as `60 k`, a half-typed function name and a function or error show their typeset input with no result, instead of vanishing.
- A half-typed exponent, such as `2e`, still keeps the previous result.

## Editable points and an x step on the graph (#34)

- The Graph tab has an **x step** menu: Auto, which follows the zoom, or a fixed 1, 0.5, 0.1 or 0.01. A tap, a drag or an arrow key snaps the point to that step, and the choice is remembered.
- With Auto, an arrow key moves the point about 4 px; with a fixed step, it moves one step.
- The point's label sits beside its dot, with the curve, x, y and slope, and a × button that removes the point. It turns to the other side, or above the dot, rather than leave the plot.
- The x in the label is a text box. Type a value and press Enter, or leave the box, to move the point to exactly that x, and the view pans to keep the point on screen. Text that is empty or not a number puts the old x back. A comma works as the decimal mark, as on a keypad that has one.
- A press on the label does not move or clear the point. The reading is still announced to screen readers as the point moves.

## Show the left side while an equation waits for its right (#33)

- While you type a trailing `=` on the Calc tab, such as `a=` or `x^2 =`, the left side shows typeset with ` =` and an empty box after it, as in the history, instead of nothing. The box marks the missing right side. Nothing is solved or shown as a result.

## Live typesetting as you type (#32)

- While you type on the Calc tab, the input shows typeset in TeX on the left, as in the history, so `x^2` and `1/4` look as they will in the history.
- The exact result sits on the right, with its `≈` value only where it adds something, as in the history.
- An equation or a definition, such as `a = 1`, `f(x) = x^2` or `x^2 = 4`, shows only its typeset input. It is not solved while you type.
- A random call, such as `random()`, shows its typeset input but no value, since each draw differs.
- A result that only repeats the input, such as `x^2` or `10 km/h`, shows the typeset input alone, with no result beside it.
- A bare number shows nothing. A bare name shows its value when it has one, such as `b`, `ans` or `pi`, and nothing when it is unknown.
- An incomplete or invalid input shows nothing, nor does a unit or word not yet known, such as `60 k` or `100 usd`.

## Easier-to-scan history (#31)

- A result that only repeats the exact result no longer shows a second `≈` line, so `a = 1` shows `1` once.
- A `≈` line still shows where it adds something, such as `≈ 0.25` under `1/4`.
- Tapping the exact result still puts it in the input. When its `≈` line is hidden, it inserts the value, such as `1.6666666666667 km / hour`, not the typed `5 km / 3 hour`.

## Trace curves on the graph (#30)

- Tap a curve on the Graph tab to put a dot on it at the tapped x, with a readout of the curve, x, y and slope. A tap within about 22 px of a curve picks the nearest one; a tap on empty space clears the marker.
- Drag the dot to slide it along its curve. Dragging anywhere else still moves the view.
- With a keyboard, focus the graph: Enter puts a marker at the centre of the view, Left and Right move it, and Escape clears it.
- The marker follows the sliders, zoom and pan, and disappears when its curve is removed.

## See results while you type (#29)

- On the Calc tab, a faint result shows under the entries while you type, once typing pauses for a moment, so `2+3` shows `5` before you press Enter.
- Nothing shows for an incomplete or invalid input, for an equation or a definition, or when the result would only repeat what you typed.
- The preview changes nothing: history, variables, `ans` and saved state stay as they were, and Enter works as before.

## More room for the graph (#28)

- The graph fills the panel, and the page no longer scrolls inside it.
- Zoom and Reset are small buttons in the corner of the graph.
- The function list is one row over the top of the graph that scrolls sideways.
- Each slider is one slim line, and with many sliders only the slider area scrolls.
- On a phone, the Graph tab hides the variable bar and the idle keyboard hint. A pending leader command still shows its hint.

## Define functions of t, m, s and b (#27)

- A function can take `t`, `m`, `s` or `b` as a parameter, as in `f(t)=2t+1`, `f(t)=t^2+1`, `f(t)=sin(t)`, `f(t)=e^(-t)` or `g(m,s)=m/s`. Its definition shows the formula without a made-up number, and calling it, as in `f(2)` or `g(6 m, 2 s)`, gives the value with its units.
- A unit that is not a parameter keeps its unit, so `f(t)=t*5 cm` keeps `cm` and `f(x)=2b` is still 2 bits.

## Plot parameters such as b, m and s (#26)

- On the Graph tab, a one-letter unit name such as `b`, `m` or `s` becomes a slider when the plot would otherwise draw nothing, so `x+b`, `m x+b` and `3t+1` plot. A stored value for the name still wins, and plots that already draw, such as `x m/cm`, are unchanged.

## Keep taps working while the keyboard suggests words (#24)

- Tapping a key, a past input or a variable while the keyboard is still composing a word now inserts at the caret and keeps the word, instead of leaving the field unchanged.

## Autocomplete names while typing (#23)

- Type two letters of a name to see matching variables, functions, `ans`, `pi` and units as chips above the input. Chips follow a word that an Android keyboard is still composing.
- Tap a chip or press Tab to insert it. A function goes in with its bracket, as in `sqrt(`.
- Up and Down choose a chip (Down picks the first, Up the last); then Enter inserts it instead of running the line. Left and Right still move the cursor.
- An exact match ranks first, so Tab keeps `5 mi` and `5 deg`. After a number and a space, units rank before functions.
- Esc hides the chips until the text changes. Recalling an earlier input shows none until you type.
- The chips stay in one row that scrolls sideways, and a long name is cut with an ellipsis.
- Units are suggested on the calculator, not on the Graph tab.

## Reuse earlier results and inputs (#22)

- `ans` stands for the last result, as in `sqrt(ans)`.
- Starting a line with `+`, `×`, `÷` or `^` puts `ans` in front.
- Tap a past input or result to insert it at the cursor.

## Fix wrong symbolic results (#21)

- `solve` no longer offers a solution at which the equation is undefined, as in `(x-2)/(x-2) = x-1`.
- Matrix and list arithmetic now shows the same result symbolically and numerically.
- Fractional powers of negative numbers, such as `(-8)^(1/3)`, show the complex principal value in both places.

## Put + and − on the key row (#20)

- The touch key row now has + and −, so you no longer switch keyboard layouts for them.
- The e and comma keys are gone; both are on the phone keyboard.

## Fit notched phones and set the installed-app look (#19)

- The page now extends to the screen edges and keeps its content clear of notches and the home indicator.
- The installed app opens without browser chrome; its title bar uses the app background instead of dark blue, and the splash screen matches it instead of plain white.

## Stop phone keyboards from rewriting what you type (#18)

- Autocorrect is now off in the expression field. In the history search and the Settings key fields, autocorrect and auto-capitalisation are off too, so `sin` or a command key letter is no longer capitalised or replaced.
- The Enter key on the on-screen keyboard now reads Go.

## Make the key row easier to read and reach (#17)

- The touch key row is now two rows that fit on screen down to 320 px wide, so no keys hide off the edge.
- Keys use a serif font; x and |x| are italic, and multiply is a clear ×.
- The Search key shows a magnifier icon.

## Make touch targets at least 44 px on phones (#16)

- On touch screens the tabs, variable chips and their delete buttons, graph zoom and slider, the paste and history menus, and the Settings fields and Reset keyboard button are now at least 44 px, so they are easier to hit.
- The history finder scrolls when the screen is short, so every match stays reachable with the keyboard open.

## Reclaim space for the history when the keyboard is open (#15)

- With the on-screen keyboard open, or on a short screen, the header is hidden and spacing is tighter, so more of the history stays visible.

## Add a touch key row for phones (#13)

- On touch screens a row above the input inserts ( ) ^ √ π x = , |x| e · ÷ at the caret, so the soft keyboard stays open.
- A search button in the row opens the history finder without the leader key.

## Link changelog entries to their pull requests (#14)

- Each entry in the Docs changelog now links its PR number to the pull request on GitHub.

## Replace Algebrite with Compute Engine for symbolic results (#9)

- Symbolic results now come from Compute Engine, so more equations solve: sin(x) = 0, sqrt(x) = 2 and others.
- Results are simplified but no longer expanded: (y + 1)^2 stays as written; 2x + x shows 3x.
- Several roots are listed as x in {2, -2}.
- Solutions are only stored as a variable when the root is exact and the equation is not periodic (tan(x) = 1 stores nothing).
- Names the engine reserves as constants, like Pi, give a hint to pick another name.

## Show free-variable unit expressions symbolically (#8)

- Expressions with units and unknown variables, like x * 5 km, now show a symbolic result instead of an error.

## Add an always-on hint line with keycaps and a Show hints setting (#7)

- A hint line above the input shows the available keys as keycaps.
- New Show hints setting to turn it off.

## Add variable handles and configurable leader-key commands (#6)

- Every variable shows a handle: tap to insert its name, body or definition (set in Settings).
- Leader-key commands for the keyboard, configurable in Settings → Keyboard.

## Evaluate units and conversions with math.js (#5)

- Units and conversions work: 5 km to m, 3 m/s to km/h.
