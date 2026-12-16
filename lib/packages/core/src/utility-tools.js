// DSH owns discovery and execution. These tools take only bounded primitives.
// No expression evaluator, tool delegation, storage, model or transport handles.
import { randomInt } from 'node:crypto';

function number(value         , min = -1e15, max = 1e15)         {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError('Number outside the supported range');
  }
  return value;
}
function integer(value         , min        , max        ) {
  const n = number(value, min, max);
  if (!Number.isInteger(n)) throw new RangeError('Expected an integer');
  return n;
}
function day(value         ) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) throw new Error('Use YYYY-MM-DD');
  const timestamp = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid calendar date');
  }
  return timestamp / 86400000;
}

const units = new Map                          ([
  ['s', ['time', 1]], ['min', ['time', 60]], ['h', ['time', 3600]], ['day', ['time', 86400]],
  ['mm', ['length', 1]], ['cm', ['length', 10]], ['m', ['length', 1000]], ['km', ['length', 1e6]],
  ['mg', ['mass', 1]], ['g', ['mass', 1000]], ['kg', ['mass', 1e6]],
  ['Wh', ['energy', 1]], ['kWh', ['energy', 1000]],
]);
const num = { type: 'number' };
const unit = { type: 'string', enum: [...units.keys()] };
const date = { type: 'string', description: 'YYYY-MM-DD' };

function utility(name        , description        , fields                        ,
  compute                                           ) {
  const keys = Object.keys(fields);
  return {
    name, description,
    parameters: { type: 'object', properties: fields, required: keys, additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { result: num }, required: ['result'], additionalProperties: false },
      render: (_args         , value         ) => [{ type: 'text'         , text: JSON.stringify(value) }],
    },
    execute: async (args                         ) => {
      if (!args || Object.keys(args).length !== keys.length || !keys.every(k => Object.hasOwn(args, k))) {
        throw new Error('Expected only the declared arguments');
      }
      const result = compute(args);
      if (!Number.isFinite(result)) throw new RangeError('Result outside the supported range');
      return { result };
    },
  };
}

export function createUtilityTools() {
  return [
    utility('psyche_calculate', 'Arithmetic on two numbers, each between -1e15 and 1e15.',
      { a: num, operation: { type: 'string', enum: ['+', '-', '*', '/'] }, b: num }, args => {
        const a = number(args.a), b = number(args.b);
        switch (args.operation) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': if (b !== 0) return a / b;
        }
        throw new Error('Invalid operation or zero divisor');
      }),
    utility('psyche_convert', 'Convert units of the same dimension.', { value: num, from: unit, to: unit }, args => {
      const from = units.get(args.from          ), to = units.get(args.to          );
      if (!from || !to || from[0] !== to[0]) throw new Error('Incompatible units');
      return number(args.value) * from[1] / to[1];
    }),
    utility('psyche_days', 'Signed number of calendar days from start to end.', { start: date, end: date },
      args => day(args.end) - day(args.start)),
    utility('psyche_dice', 'Roll 1–100 fair dice with 2–1000000 sides each. Returns the total.',
      { count: num, sides: num }, args => {
        const count = integer(args.count, 1, 100), sides = integer(args.sides, 2, 1e6);
        let sum = 0;
        for (let i = 0; i < count; i++) sum += randomInt(1, sides + 1);
        return sum;
      }),
    utility('psyche_probability', 'Chance of at least one success in 1–1000000 independent trials. Input and output probabilities are fractions from 0 to 1.',
      { chance: num, trials: num }, args => {
        const chance = number(args.chance, 0, 1), trials = integer(args.trials, 1, 1e6);
        return chance === 1 ? 1 : -Math.expm1(trials * Math.log1p(-chance));
      }),
  ];
}


//# sourceURL=packages\core\src\utility-tools.ts