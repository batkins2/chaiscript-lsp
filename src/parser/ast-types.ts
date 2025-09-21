import { Token } from "./types";

// Root AST type
export type Ast =
  | { type: "program"; declarations: Declaration[] }
  | { type: "error"; message: string; declarations: Declaration[] };

// Base declaration types
export type Declaration = 
  | VarDeclaration 
  | FunctionDeclaration 
  | ClassDeclaration;

// Statement types (separate from declarations)
export type Statement = 
  | ExpressionStatement 
  | BlockStatement
  | IfStatement 
  | WhileStatement 
  | ForStatement 
  | ForEachStatement 
  | SwitchStatement 
  | TryCatchStatement
  | ReturnStatement
  | BreakStatement
  | ContinueStatement;

// Expression types
export type Expression = 
  | LiteralExpression
  | VariableExpression
  | UnaryExpression
  | BinaryExpression
  | LogicalExpression
  | GroupingExpression
  | CallExpression
  | GetExpression
  | SetExpression
  | IndexExpression
  | IndexSetExpression
  | AssignExpression
  | CompoundAssignExpression
  | ThisExpression
  | SuperExpression
  | NewExpression
  | LambdaExpression
  | ArrayExpression
  | MapExpression;

// --- DECLARATIONS ---

export interface VarDeclaration {
  type: "varDeclaration";
  name: Token;
  initializer: Expression | null;
  isConst?: boolean;
  isAuto?: boolean;
  attributes?: AttributeAnnotation[];
}

export interface FunctionDeclaration {
  type: "functionDeclaration";
  name: Token;
  params: FunctionParameter[];
  body: Statement[];
  isMethod?: boolean;
  isConstructor?: boolean;
  isStatic?: boolean;
}

export interface ClassDeclaration {
  type: "classDeclaration";
  name: Token;
  methods: FunctionDeclaration[];
  attributes: VarDeclaration[];
  superClass?: Token;
}

// --- STATEMENTS ---

export interface BlockStatement {
  type: "block";
  statements: Statement[];
}

export interface ExpressionStatement {
  type: "expressionStatement";
  expression: Expression;
}

export interface IfStatement {
  type: "ifStatement";
  condition: Expression;
  thenBranch: Statement;
  elseBranch: Statement | null;
}

export interface WhileStatement {
  type: "whileStatement";
  condition: Expression;
  body: Statement;
}

export interface ForStatement {
  type: "forStatement";
  initializer: Expression | VarDeclaration | null;
  condition: Expression | null;
  increment: Expression | null;
  body: Statement;
}

export interface ForEachStatement {
  type: "forEachStatement";
  variable: Token;
  iterable: Expression;
  body: Statement;
}

export interface SwitchStatement {
  type: "switchStatement";
  condition: Expression;
  cases: SwitchCase[];
}

export interface TryCatchStatement {
  type: "tryCatchStatement";
  tryBlock: Statement;
  catchVariable: Token | null;
  catchBlock: Statement | null;
  finallyBlock: Statement | null;
}

export interface ReturnStatement {
  type: "returnStatement";
  keyword: Token;
  value: Expression | null;
}

export interface BreakStatement {
  type: "breakStatement";
  keyword: Token;
}

export interface ContinueStatement {
  type: "continueStatement";
  keyword: Token;
}

// --- EXPRESSIONS ---

export interface LiteralExpression {
  type: "literal";
  value: any;
}

export interface VariableExpression {
  type: "variable";
  name: Token;
}

export interface UnaryExpression {
  type: "unary";
  operator: Token;
  right: Expression;
}

export interface BinaryExpression {
  type: "binary";
  left: Expression;
  operator: Token;
  right: Expression;
}

export interface LogicalExpression {
  type: "logical";
  left: Expression;
  operator: Token;
  right: Expression;
}

export interface GroupingExpression {
  type: "grouping";
  expression: Expression;
}

export interface CallExpression {
  type: "call";
  callee: Expression;
  paren: Token;
  arguments: Expression[];
}

export interface GetExpression {
  type: "get";
  object: Expression;
  name: Token;
}

export interface SetExpression {
  type: "set";
  object: Expression;
  name: Token;
  value: Expression;
}

export interface IndexExpression {
  type: "index";
  object: Expression;
  index: Expression;
}

export interface IndexSetExpression {
  type: "indexSet";
  object: Expression;
  index: Expression;
  value: Expression;
}

export interface AssignExpression {
  type: "assign";
  name: Token;
  value: Expression;
}

export interface CompoundAssignExpression {
  type: "compound_assign";
  name: Token;
  operator: Token;
  value: Expression;
}

export interface ThisExpression {
  type: "this";
  keyword: Token;
}

export interface SuperExpression {
  type: "super";
  keyword: Token;
  method: Token;
}

export interface NewExpression {
  type: "new";
  keyword: Token;
  className: Token;
  arguments: Expression[];
}

export interface LambdaExpression {
  type: "lambda";
  params: Token[];
  body: Statement | Expression;
}

export interface ArrayExpression {
  type: "array";
  elements: Expression[];
}

export interface MapExpression {
  type: "map";
  keys: Expression[];
  values: Expression[];
}

// --- HELPER TYPES ---

export interface AttributeAnnotation {
  type: "attributeAnnotation";
  name: Token;
  value: Expression | null;
}

export interface FunctionParameter {
  name: Token;
  defaultValue?: Expression;
}

export interface SwitchCase {
  value: Expression | null; // null for default case
  statements: Statement[];
}

// --- IMPORT MODULE SUPPORT ---

export interface ImportDeclaration {
  type: "importDeclaration";
  path: Token;
}
