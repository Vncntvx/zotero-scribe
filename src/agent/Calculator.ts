/**
 * Bounded arithmetic evaluator for the `calculate` tool. It deliberately
 * supports a small grammar instead of evaluating JavaScript: numbers,
 * parentheses, +, -, *, / and a fixed function whitelist.
 */
export function calculate(expression: string): number {
  const parser = new ExpressionParser(expression);
  const value = parser.parse();
  if (!Number.isFinite(value)) {
    throw new Error("Expression did not produce a finite number.");
  }
  return value;
}

type Token =
  | { kind: "number"; value: number }
  | { kind: "name"; value: string }
  | { kind: "operator"; value: string }
  | { kind: "end" };

class ExpressionParser {
  private readonly tokens: Token[];
  private index = 0;

  constructor(source: string) {
    this.tokens = tokenize(String(source ?? ""));
  }

  public parse(): number {
    const value = this.expression();
    if (this.peek().kind !== "end") {
      throw new Error("Unexpected token in expression.");
    }
    return value;
  }

  private expression(): number {
    let value = this.term();
    while (this.matchOperator("+") || this.matchOperator("-")) {
      const operator = this.tokens[this.index - 1];
      if (operator.kind !== "operator") break;
      const right = this.term();
      value = operator.value === "+" ? value + right : value - right;
    }
    return value;
  }

  private term(): number {
    let value = this.factor();
    while (this.matchOperator("*") || this.matchOperator("/")) {
      const operator = this.tokens[this.index - 1];
      if (operator.kind !== "operator") break;
      const right = this.factor();
      if (operator.value === "/" && right === 0) {
        throw new Error("Division by zero.");
      }
      value = operator.value === "*" ? value * right : value / right;
    }
    return value;
  }

  private factor(): number {
    if (this.matchOperator("-")) return -this.factor();
    if (this.matchOperator("+")) return this.factor();
    return this.primary();
  }

  private primary(): number {
    const token = this.advance();
    if (token.kind === "number") return token.value;
    if (token.kind === "name") {
      const name = token.value;
      if (!this.matchOperator("(")) {
        throw new Error(`Unknown identifier: ${name}`);
      }
      const args: number[] = [];
      if (!this.matchOperator(")")) {
        do {
          args.push(this.expression());
        } while (this.matchOperator(","));
        this.expectOperator(")");
      }
      return applyFunction(name, args);
    }
    if (token.kind === "operator" && token.value === "(") {
      const value = this.expression();
      this.expectOperator(")");
      return value;
    }
    throw new Error("Expected a number, function or parenthesis.");
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { kind: "end" };
  }

  private advance(): Token {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  private matchOperator(value: string): boolean {
    const token = this.peek();
    if (token.kind === "operator" && token.value === value) {
      this.index += 1;
      return true;
    }
    return false;
  }

  private expectOperator(value: string): void {
    if (!this.matchOperator(value)) throw new Error(`Expected "${value}".`);
  }
}

function applyFunction(name: string, args: number[]): number {
  switch (name) {
    case "abs":
      requireArity(name, args, 1);
      return Math.abs(args[0]);
    case "log":
      requireArity(name, args, 1);
      if (args[0] <= 0) throw new Error("log requires a positive value.");
      return Math.log(args[0]);
    case "pow":
      requireArity(name, args, 2);
      return Math.pow(args[0], args[1]);
    case "mean":
      if (!args.length) throw new Error("mean requires at least one value.");
      return args.reduce((sum, value) => sum + value, 0) / args.length;
    case "max":
      if (!args.length) throw new Error("max requires at least one value.");
      return Math.max(...args);
    case "min":
      if (!args.length) throw new Error("min requires at least one value.");
      return Math.min(...args);
    case "sum":
      return args.reduce((sum, value) => sum + value, 0);
    default:
      throw new Error(`Unknown function: ${name}`);
  }
}

function requireArity(name: string, args: number[], count: number): void {
  if (args.length !== count) {
    throw new Error(`${name} expects ${count} argument(s).`);
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (/[0-9.]/.test(character)) {
      const match = source
        .slice(index)
        .match(/^[0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?/i);
      if (!match) throw new Error("Malformed number.");
      tokens.push({ kind: "number", value: Number(match[0]) });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(character)) {
      const match = source.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (!match) throw new Error("Malformed identifier.");
      tokens.push({ kind: "name", value: match[0].toLowerCase() });
      index += match[0].length;
      continue;
    }
    if ("+-*/(),".includes(character)) {
      tokens.push({ kind: "operator", value: character });
      index += 1;
      continue;
    }
    throw new Error(`Unsupported character: ${character}`);
  }
  tokens.push({ kind: "end" });
  return tokens;
}
