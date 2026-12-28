// The inputs whose outcomes were captured from the synchronous calculate and preview, and how they were
// read. test/fixtures/asyncOutcomes.json holds those outcomes; it is never regenerated from async code.
import { calculate } from '../src/engine.ts'
import { preview } from '../src/preview.ts'

export const VARS = { a: '3', ans: '7', f: 'f(x) = x^2', v: '[1, 2, 3]' }

export const INPUTS = [
  ...['2+3', '1/3+1/6', 'sqrt(8)', '2^100', '10^30+1', '0.1+0.2', 'pi*2', 'e^(i*pi)', 'sqrt(-4)'],
  ...['100!', 'sin(30)', 'cos(pi)', 'atan(1)', 'log(100, 10)', 'ln(e^2)', '20% of 80', '80 + 20%'],
  ...['a*4', 'ans+1', 'f(4)', 'sum(v)', 'v*2', '[1,2;3,4]*[5;6]', 'det([1,2;3,4])', 'mean(1,2,3)'],
  ...['b = 2+3', 'g(x) = a*x+1', 'h(x) = sin(x)', 'a = a+1', 'x^2 = 4', 'x^2+1 = 0', '2x+3 = 7'],
  ...['2 = 2', '1 = 2', 'sin(x) = 0', 'x in {1, 2}', 'solve(x^2 = 9, x)', 'diff(x^2)', 'f(x)=x^2'],
  ...['integrate(x^2, x, 0, 1)', 'limit(sin(x)/x, x, 0)', 'simplify(2x+3x)', 'factor(x^2-1)'],
  ...['expand((x+1)^2)', '5 km to m', '2 kg + 3 g', '"abc"', '0xFF', '1e400', '1/0', '2×3÷4'],
  ...['2+3 # note', '', '   ', '# only', '2+', '2+*3', '(1+2', '[1,2;', 'foo(1)', 'x+y = 1'],
  ...['ans = 5', 'sin_rad = 3', '5 km + 3 @s', 'gcd(3)', '1; 2', 'a=', '= 4', 'x', 'y+1', '7'],
]

export const ANGLES = ['rad', 'deg'] as const

async function outcomeOf(run: () => unknown): Promise<unknown> {
  try {
    return { value: await run() }
  } catch (error) {
    const { message, hint, pos } = error as Error & { hint?: string; pos?: number }
    return { message, hint, pos }
  }
}

/** What calculate and preview give for `input`, as JSON keeps it. */
export async function capture(input: string, angle: (typeof ANGLES)[number]): Promise<unknown> {
  const outcome = {
    calculate: await outcomeOf(() => calculate(input, { ...VARS }, false, angle)),
    stored: await outcomeOf(() => calculate(input, { ...VARS }, true, angle)),
    preview: await outcomeOf(() => preview(input, { ...VARS }, angle)),
  }
  return JSON.parse(JSON.stringify(outcome))
}
