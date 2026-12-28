import type { Tree } from './tree.ts'

// The Python SymPy runs for one calculation. It builds the expression from the tree, refuses before any step that
// would take too long or too much memory, and reports the value as JSON text, so the page reads the same result as
// the calculator's own. A value is never rewritten before it is reported: a simplified or expanded form is used only
// when it agrees with the value built from the tree.
const PROGRAM = `
import json
import math
import sys
import time
import sympy as sp
from mpmath import mp
from sympy.core.evalf import PrecisionExhausted
from sympy.printing.str import StrPrinter

POWER_DIGITS = 100000
ROOT_DIGITS = 60
FACTORIAL_LIMIT = 1000
EXP_LIMIT = 10000
BIG_RATIONAL = 10000
READABLE_DIGITS = 20
INTEGER_DIGITS = 1000
RUN_SECONDS = 5.0
PRETTY_SECONDS = 1.0
TOOL = 4
ENDS = []
POINTS = [sp.Float('0.3'), sp.Float('-1.7'), sp.Float('2.5')]
SPREAD = sp.Float('0.61')
TOLERANCE = sp.Float('1e-20')


class Declined(Exception):
    pass


class Deadline(BaseException):
    # raised inside a budget once its time is up; a BaseException, so SymPy's own except Exception does not hide it
    pass


def check(*args):
    # the monitoring callback: every function start and every backward jump asks whether the time is up
    if ENDS and time.monotonic() > ENDS[-1]:
        raise Deadline()


def budget(end, fn, *args):
    # fn runs until the instant end (time.monotonic) or the end of an enclosing budget, whichever is first; a Deadline is
    # raised in it then. Monitoring is on only while a budget runs, and mpmath's precision is put back afterwards, so the
    # enclosing budget keeps its own.
    end = min([end] + ENDS)
    precision = mp.prec
    if sys.monitoring.get_tool(TOOL) is None:
        sys.monitoring.use_tool_id(TOOL, 'sumeral')
    sys.monitoring.register_callback(TOOL, sys.monitoring.events.PY_START, check)
    sys.monitoring.register_callback(TOOL, sys.monitoring.events.JUMP, check)
    ENDS.append(end)
    sys.monitoring.set_events(TOOL, sys.monitoring.events.PY_START | sys.monitoring.events.JUMP)
    try:
        return fn(*args)
    finally:
        ENDS.pop()
        if not ENDS:
            sys.monitoring.set_events(TOOL, 0)
        mp.prec = precision


class Calc(StrPrinter):
    # the calculator's own names: i for the imaginary unit, e, pi, ln and abs, and x! for a factorial; a name the
    # user has defined is written as the constant in another way, so the text reads back the same
    def _print_ImaginaryUnit(self, expr):
        return 'sqrt(-1)' if 'i' in SHADOWED else 'i'

    def _print_Exp1(self, expr):
        return 'exp(1)' if 'e' in SHADOWED else 'e'

    def _print_Pi(self, expr):
        return '(4*atan(1))' if 'pi' in SHADOWED else 'pi'

    def _print_Abs(self, expr):
        return 'abs(%s)' % self._print(expr.args[0])

    def _print_log(self, expr):
        return 'ln(%s)' % self._print(expr.args[0])

    def _print_factorial(self, expr):
        return '(%s)!' % self._print(expr.args[0])


def exact(expr, subs):
    # the value as a 30-digit number, or None when SymPy cannot tell it from zero within 1000 digits
    try:
        return expr.evalf(30, subs=subs, maxn=1000, strict=True)
    except PrecisionExhausted:
        return None


def digits_over(n, limit):
    # whether |n| has more than limit digits; a long integer is not turned into text to find out
    n = abs(int(n))
    if n.bit_length() * 0.30103 > limit + 1:
        return True
    return len(str(n)) > limit


def big_rational(expr):
    # a fraction or integer whose parts SymPy would build as big integers in a step it cannot stop
    return any(abs(r.p) > BIG_RATIONAL or r.q > BIG_RATIONAL for r in expr.atoms(sp.Rational))


def base_size(base):
    # log10 of the number a power's base grows by: the largest integer it holds, at least 2
    if base.free_symbols:
        largest = max([abs(int(a)) for a in base.atoms(sp.Integer)] + [2])
        return math.log10(largest)
    if base.is_Rational:
        return math.log10(max(abs(base.p), abs(base.q), 2))
    return math.log10(max(float(sp.Abs(sp.N(base, 30))), 2))


def check_pow(base, exponent):
    # digits of base**exponent is about |exponent| * log10(base): refused past POWER_DIGITS. With a free name in the
    # exponent SymPy splits it into big integers at construction, so any big part of it is refused too.
    if exponent.free_symbols:
        if big_rational(exponent):
            raise Declined()
        return
    if exponent == 0:
        return
    if exponent.is_Rational:
        size = math.log10(abs(exponent.p)) - math.log10(exponent.q)
    else:
        size = math.log10(float(sp.Abs(sp.N(exponent, 30))))
    if size + math.log10(base_size(base)) > math.log10(POWER_DIGITS):
        raise Declined()


def guard_powers():
    # every power of an integer or fraction SymPy builds, whether typed, split from a free exponent or made by a
    # rewrite, is refused before it is evaluated when its digits would pass POWER_DIGITS. Installed once per
    # interpreter, so repeated runs do not stack wrappers. ponytail: products of already-bounded integers are not
    # guarded; add a bound on the product if a case gets through.
    if getattr(sp, 'POWER_GUARDED', False):
        return
    for cls in (sp.Integer, sp.Rational):
        original = cls._eval_power

        def guarded(self, expt, original=original):
            if expt.is_Rational and abs(expt.p) * math.log10(max(abs(self.p), self.q, 2)) > POWER_DIGITS * expt.q:
                raise Declined()
            return original(self, expt)

        cls._eval_power = guarded
    sp.POWER_GUARDED = True


guard_powers()


def check_factorial(arg):
    value = sp.N(arg, 30)
    if not arg.free_symbols and value.is_real and bool(value > FACTORIAL_LIMIT):
        raise Declined()


def check_argument(arg):
    if arg.free_symbols:
        if big_rational(arg):
            raise Declined()
        return
    if bool(sp.Abs(sp.N(arg, 30)) > EXP_LIMIT):
        raise Declined()


def bounded(fn):
    def call(args):
        check_argument(args[0])
        return fn(args[0])
    return call


def in_degrees(fn):
    return lambda args: fn(args[0] * sp.pi / 180)


def out_degrees(fn):
    return lambda args: 180 / sp.pi * fn(args[0])


def check_root(base, exponent):
    # SymPy factors the integers of a root of a rational, which takes too long past ROOT_DIGITS digits
    if exponent.is_integer is True or not base.is_Rational:
        return
    if digits_over(base.p, ROOT_DIGITS) or digits_over(base.q, ROOT_DIGITS):
        raise Declined()


def power(args):
    check_pow(args[0], args[1])
    check_root(args[0], args[1])
    return args[0] ** args[1]


def factorial_of(args):
    check_factorial(args[0])
    return sp.factorial(args[0])


OPERATORS = {
    'add': lambda a: a[0] + a[1],
    'sub': lambda a: a[0] - a[1],
    'mul': lambda a: a[0] * a[1],
    'div': lambda a: a[0] / a[1],
    'pow': power,
    'neg': lambda a: -a[0],
    'fact': factorial_of,
}

FUNCTIONS = {
    'sqrt': lambda a: power([a[0], sp.Rational(1, 2)]),
    'abs': lambda a: sp.Abs(a[0]),
    'exp': bounded(sp.exp),
    'ln': lambda a: sp.log(a[0]),
    'log': lambda a: sp.log(a[0]) if len(a) == 1 else sp.log(a[0]) / sp.log(a[1]),
    'log10': lambda a: sp.log(a[0]) / sp.log(10),
    'sin': lambda a: sp.sin(a[0]),
    'cos': lambda a: sp.cos(a[0]),
    'tan': lambda a: sp.tan(a[0]),
    'asin': lambda a: sp.asin(a[0]),
    'acos': lambda a: sp.acos(a[0]),
    'atan': lambda a: sp.atan(a[0]),
    'sinh': bounded(sp.sinh),
    'cosh': bounded(sp.cosh),
    'tanh': bounded(sp.tanh),
    'sin_deg': in_degrees(sp.sin),
    'cos_deg': in_degrees(sp.cos),
    'tan_deg': in_degrees(sp.tan),
    'asin_deg': out_degrees(sp.asin),
    'acos_deg': out_degrees(sp.acos),
    'atan_deg': out_degrees(sp.atan),
}

CONSTANTS = {'pi': sp.pi, 'e': sp.E, 'i': sp.I}


def non_finite(value):
    return value.has(sp.zoo, sp.nan, sp.oo, sp.S.NegativeInfinity, sp.AccumBounds)


def unresolved(tree, value):
    # a closed sum or difference that SymPy cannot tell from zero
    return (
        tree.get('op') in ('add', 'sub')
        and not value.free_symbols
        and not value.is_Number
        and exact(value, {}) is None
    )


def build(tree, root=False):
    value = build_node(tree)
    # a non-finite part is declined where it appears, so no later step meets it
    if non_finite(value):
        raise Declined()
    if unresolved(tree, value):
        # at the root it is zero; anywhere else it would silently change the value of what it is part of
        if root:
            return None
        raise Declined()
    return value


def build_node(tree):
    if 'num' in tree:
        return sp.Rational(tree['num'])
    if 'sym' in tree:
        # a free name is real, as the calculator reads it
        return sp.Symbol(tree['sym'], real=True)
    if 'const' in tree:
        return CONSTANTS[tree['const']]
    args = [build(arg) for arg in tree['args']]
    if 'op' in tree:
        return OPERATORS[tree['op']](args)
    return FUNCTIONS[tree['fn']](args)


def clean(text):
    # a 15-digit SymPy float without its trailing zeros
    mantissa, marker, exponent = text.partition('e')
    if '.' in mantissa:
        mantissa = mantissa.rstrip('0').rstrip('.')
    return mantissa + marker + exponent


def real_text(part):
    if part == 0:
        return '0'
    if part.is_Integer and not digits_over(part, INTEGER_DIGITS):
        return str(part)
    return clean(str(sp.N(part, 15)))


def assemble(real, imaginary):
    if imaginary == '0':
        return real
    unit = {'1': 'i', '-1': '-i'}.get(imaginary, imaginary + 'i')
    if real == '0':
        return unit
    sign = '' if imaginary.startswith('-') else '+'
    return real + sign + unit


def numeric_of(value):
    if value.free_symbols:
        return ''
    number = value if value.is_Number else exact(value, {})
    if number is None:
        raise Declined()
    real_part, imaginary_part = number.as_real_imag()
    return assemble(real_text(real_part), real_text(imaginary_part))


def too_long(value):
    # a number the calculator cannot show whole: a fraction with a 20-digit part, an integer of 1000 digits, or a
    # power of a fraction to a power that is not whole, which SymPy leaves unevaluated
    for number in value.atoms(sp.Rational):
        if number.q == 1:
            if digits_over(number.p, INTEGER_DIGITS):
                return True
        elif digits_over(number.p, READABLE_DIGITS) or digits_over(number.q, READABLE_DIGITS):
            return True
    for power_term in value.atoms(sp.Pow):
        base, exponent = power_term.args
        if base.is_Rational and base.q != 1 and exponent.is_integer is not True:
            return True
    return False


def powers_of_sums(value):
    return sum(1 for power in value.atoms(sp.Pow) if power.base.is_Add)


def fitting(expr, limit):
    # the expression when it is short enough to show and its text is no longer than limit, else declined
    if too_long(expr) or len(Calc().doprint(expr)) > limit:
        raise Declined()
    return expr


def agrees(candidate, value):
    # the candidate has the value of the built expression: at the closed value, or at each point of its free names
    names = sorted(value.free_symbols, key=str)
    points = [{}] if not names else [{name: point + sp.Float(i) * SPREAD for i, name in enumerate(names)} for point in POINTS]
    for subs in points:
        want = exact(value, subs)
        got = exact(candidate, subs)
        if want is None or got is None or got.free_symbols:
            return False
        if not bool(sp.Abs(got - want) <= TOLERANCE * sp.Abs(want)):
            return False
    return True


def prettiest(value):
    # the plain value, or its expansion (closed values) or simplification (few operations) when it agrees with the
    # value and fits in the plain text's length or 80 characters: the fewest powers of sums, then the fewest
    # operations, then the shortest text. The attempts share one second; one that raises, runs out of time or is
    # not accepted is dropped.
    if value.is_Number:
        return value
    end = time.monotonic() + PRETTY_SECONDS
    limit = max(len(Calc().doprint(value)), 80)
    attempts = []
    if not value.free_symbols:
        attempts.append(sp.expand)
    if sp.count_ops(value) <= 40:
        attempts.append(sp.simplify)
    options = [value]
    for attempt in attempts:
        try:
            options.append(budget(end, lambda: accepted(attempt(value), value, limit)))
        except (Exception, Deadline):
            pass
    return min(options, key=lambda option: (powers_of_sums(option), sp.count_ops(option), len(Calc().doprint(option))))


def accepted(candidate, value, limit):
    if not agrees(candidate, value):
        raise Declined()
    return fitting(candidate, limit)


def report(value):
    numeric = numeric_of(value)
    long = too_long(value)
    shown = value if long else prettiest(value)
    return {
        'zero': False,
        'long': long,
        'numeric': numeric,
        'symbolic': '' if long else Calc().doprint(shown).replace('**', '^'),
        'tex': '' if long else sp.latex(shown),
    }


def compute(tree):
    value = build(tree, True)
    if value is None:
        return {'declined': False, 'zero': True, 'long': False, 'numeric': '0', 'symbolic': '', 'tex': ''}
    return dict(report(value), declined=False)


def run(tree):
    # SymPy is only an upgrade: whatever goes wrong in it, or takes longer than RUN_SECONDS, is declined
    try:
        return budget(time.monotonic() + RUN_SECONDS, compute, tree)
    except (Exception, Deadline):
        return {'declined': True}
`

/** The definitions of the program with a simplification run, so the first calculation after the load is not slow. */
export const WARM_UP = `${PROGRAM}
SHADOWED = []
_warm = sp.simplify(sp.sin(sp.Symbol('x', real=True)) ** 2 + sp.cos(sp.Symbol('x', real=True)) ** 2)
`

/**
 * The Python program that computes `tree` and gives its result as JSON text, as the runner's last expression.
 * `shadowed` lists the constants (e, pi, i) the user has defined, which the result's text must not name.
 */
export function programFor(tree: Tree, shadowed: readonly string[]): string {
  return `${PROGRAM}\nSHADOWED = ${JSON.stringify(shadowed)}\njson.dumps(run(json.loads(${JSON.stringify(JSON.stringify(tree))})))\n`
}
