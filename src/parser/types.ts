// Token Types Enum
export enum TokenType {
  // Single-character tokens
  LEFT_PAREN, RIGHT_PAREN, LEFT_BRACE, RIGHT_BRACE,
  LEFT_BRACKET, RIGHT_BRACKET,
  COMMA, DOT, MINUS, PLUS, SEMICOLON, SLASH, STAR,
  PERCENT, COLON,
  
  // One or two character tokens
  BANG, BANG_EQUAL, EQUAL, EQUAL_EQUAL,
  GREATER, GREATER_EQUAL, LESS, LESS_EQUAL,
  
  // Compound assignment operators
  PLUS_EQUAL,    // +=
  MINUS_EQUAL,   // -=
  STAR_EQUAL,    // *=
  SLASH_EQUAL,   // /=
  PERCENT_EQUAL, // %=
  
  // Three-character tokens
  EQUAL_EQUAL_EQUAL,
  BANG_EQUAL_EQUAL,
  
  // Literals
  IDENTIFIER, STRING, NUMBER,
  
  // Keywords - Control Flow
  AND, OR, IF, ELSE, WHILE, FOR, FOREACH, SWITCH, CASE, DEFAULT,
  
  // Keywords - Declarations
  FUNCTION, VAR, CONST, AUTO, GLOBAL, ATTR, 
  
  // Keywords - OOP
  CLASS, THIS, NEW, SUPER, OVERRIDE, DEF,
  
  // Keywords - Flow Control
  RETURN, BREAK, CONTINUE,
  
  // Keywords - Literal Values
  TRUE, FALSE, NULL, NAN, INFINITY,
  
  // Keywords - Exception Handling
  TRY, CATCH, FINALLY, THROW,
  
  // Keywords - Module/Dynamic Execution
  IMPORT, EVAL,
  
  // ChaiScript Specific
  LAMBDA, ATTR_ANNOTATION,
  
  AMPERSAND,
  AMPERSAND_AMPERSAND, // &&
  PIPE,
  PIPE_PIPE, // ||

  PLUS_PLUS,   // ++
  MINUS_MINUS, // --

  // End of file
  EOF
}

// Token Interface
export interface Token {
  type: TokenType;
  lexeme: string;
  literal: any;
  line: number;
  column: number;
}

// Add a base interface that all AST nodes will extend
export interface BaseNode {
  token?: Token; // Reference to the primary token for this node
}

// --- AST NODE TYPES ---

// Root AST type - add BaseNode extension
export type Ast = {
  type: "program";
  declarations: Declaration[];
  token?: Token; // Start token of the program
} | {
  type: "error";
  message: string;
  declarations?: Declaration[];
  token?: Token; // The token where the error occurred
};

// --- DECLARATIONS ---

export type Declaration = 
  | VarDeclaration 
  | FunctionDeclaration 
  | ClassDeclaration;

export interface VarDeclaration extends BaseNode {
  type: "varDeclaration";
  name: Token;
  initializer: Expression | null;
  isConst?: boolean;
  isAuto?: boolean;
  isGlobal?: boolean; // Add this field
  // token already exists - represents the 'var', 'const', or 'auto' keyword
}

export interface FunctionDeclaration extends BaseNode {
  type: "functionDeclaration";
  name: Token;
  params: { name: Token; defaultValue?: Expression }[];
  body: Statement[];
  isMethod?: boolean; // Flag to distinguish between functions and methods
  token?: Token; // The 'function' or 'def' keyword
}

export interface ClassDeclaration extends BaseNode {
  type: "classDeclaration";
  name: Token;
  methods: FunctionDeclaration[];
  attributes?: VarDeclaration[];
  superClass?: Expression;
  token?: Token; // The 'class' keyword
  endToken?: Token; // The closing brace token
}

// --- STATEMENTS ---

export type Statement = 
  | BlockStatement
  | ExpressionStatement 
  | IfStatement 
  | WhileStatement 
  | ForStatement
  | ForEachStatement
  | ReturnStatement
  | BreakStatement
  | ContinueStatement
  | SwitchStatement
  | VarDeclaration
  | ThrowStatement
  | TryCatchStatement;

export interface ThrowStatement extends BaseNode {
  type: "throwStatement";
  keyword: Token; // already has token as 'keyword'
  value: Expression | null;
}

export interface BlockStatement extends BaseNode {
  type: "block";
  statements: Statement[];
  // token already exists - represents the '{' opening brace
  endToken?: Token; // The '}' closing brace
}

export interface ExpressionStatement extends BaseNode {
  type: "expressionStatement";
  expression: Expression;
  // token already exists - represents the ';' semicolon
}

export interface IfStatement extends BaseNode {
  type: "ifStatement";
  condition: Expression;
  thenBranch: Statement;
  elseBranch: Statement | null;
  // token already exists - represents the 'if' keyword
  elseToken?: Token; // The 'else' keyword if present
}

export interface WhileStatement extends BaseNode {
  type: "whileStatement";
  condition: Expression;
  body: Statement;
  token?: Token; // The 'while' keyword
}

export interface ForStatement extends BaseNode {
  type: "forStatement";
  initializer: VarDeclaration | Expression | null;
  condition: Expression | null;
  increment: Expression | null;
  body: Statement;
  token?: Token; // The 'for' keyword
}

export interface ForEachStatement extends BaseNode {
  type: "forEachStatement";
  variable: Token;
  iterable: Expression;
  body: Statement;
  token?: Token; // The 'foreach' keyword
}

export interface ReturnStatement extends BaseNode {
  type: "returnStatement";
  keyword: Token; // already has token as 'keyword'
  value: Expression | null;
}

export interface BreakStatement extends BaseNode {
  type: "breakStatement";
  keyword: Token; // already has token as 'keyword'
}

export interface ContinueStatement extends BaseNode {
  type: "continueStatement";
  keyword: Token; // already has token as 'keyword'
}

export interface SwitchStatement extends BaseNode {
  type: "switchStatement";
  condition: Expression;
  cases: SwitchCase[];
  token?: Token; // The 'switch' keyword
}

export interface SwitchCase extends BaseNode {
  value: Expression | null; // null for default case
  statements: Statement[];
  token?: Token; // The 'case' or 'default' keyword
}

// Update TryCatchStatement
export interface TryCatchStatement extends BaseNode {
  type: "tryCatchStatement";
  tryBlock: Statement;
  catchVariable: Token | null;
  catchBlock: Statement | null;
  finallyBlock: Statement | null;
  token?: Token; // The 'try' keyword
  catchToken?: Token; // The 'catch' keyword
  finallyToken?: Token; // The 'finally' keyword
}

// --- EXPRESSIONS ---

export type Expression = 
  | AssignExpression
  | LogicalExpression
  | BinaryExpression
  | UnaryExpression
  | CallExpression
  | GetExpression
  | SetExpression
  | IndexExpression
  | IndexSetExpression
  | GroupingExpression
  | LiteralExpression
  | VariableExpression
  | ThisExpression
  | SuperExpression
  | CompoundAssignExpression
  | PropertyCompoundAssignExpression
  | IndexCompoundAssignExpression
  | NewExpression
  | LambdaExpression
  | ArrayExpression
  | MapExpression
  | GlobalAccessExpression
  | PrefixIncDecExpression
  | PostfixIncDecExpression;

export interface AssignExpression extends BaseNode {
  type: "assign";
  name: Token;
  value: Expression;
  token?: Token; // The = token
}

export interface LogicalExpression extends BaseNode {
  type: "logical";
  left: Expression;
  operator: Token;
  right: Expression;
  // token is operator
}

export interface BinaryExpression extends BaseNode {
  type: "binary";
  left: Expression;
  operator: Token;
  right: Expression;
  // token is operator
}

export interface UnaryExpression extends BaseNode {
  type: "unary";
  operator: Token;
  right: Expression;
  // token is operator
}

export interface CallExpression extends BaseNode {
  type: "call";
  callee: Expression;
  paren: Token;
  arguments: Expression[];
  // token is paren
}

export interface GetExpression extends BaseNode {
  type: "get";
  object: Expression;
  name: Token;
  token?: Token; // The . token
}

export interface SetExpression extends BaseNode {
  type: "set";
  object: Expression;
  name: Token;
  value: Expression;
  token?: Token; // The = token
}

export interface IndexExpression extends BaseNode {
  type: "index";
  object: Expression;
  index: Expression;
  token?: Token; // The [ token
}

export interface IndexSetExpression extends BaseNode {
  type: "indexSet";
  object: Expression;
  index: Expression;
  value: Expression;
  token?: Token; // The = token
}

export interface GroupingExpression extends BaseNode {
  type: "grouping";
  expression: Expression;
  token?: Token; // The ( token
}

export interface LiteralExpression extends BaseNode {
  type: "literal";
  value: any;
  token?: Token; // The literal token
}

export interface VariableExpression extends BaseNode {
  type: "variable";
  name: Token;
  // token is name
}

// ThisExpression already has token (keyword)
export interface ThisExpression extends BaseNode {
  type: "this";
  keyword: Token; // already has token as 'keyword'
}

// SuperExpression already has token (keyword)
export interface SuperExpression extends BaseNode {
  type: "super";
  keyword: Token; // already has token as 'keyword'
  method: Token;
}

export interface NewExpression extends BaseNode {
  type: "new";
  className: Expression;
  arguments: Expression[];
  token?: Token; // The 'new' keyword
}

export interface LambdaExpression extends BaseNode {
  type: "lambda";
  params: Token[];
  body: Statement | Expression;
  token?: Token; // The lambda token (might be => or similar)
}

export interface ArrayExpression extends BaseNode {
  type: "array";
  elements: Expression[];
  token?: Token; // The [ token
  endToken?: Token; // The ] token
}

export interface MapExpression extends BaseNode {
  type: "map";
  keys: Expression[];
  values: Expression[];
  token?: Token; // The { token
  endToken?: Token; // The } token
}

export interface CompoundAssignExpression extends BaseNode {
  type: "compoundAssign";
  name: Token;
  operator: Token;
  value: Expression;
  // token is operator
}

export interface PropertyCompoundAssignExpression extends BaseNode {
  type: "propertyCompoundAssign";
  object: Expression;
  name: Token;
  operator: Token;
  value: Expression;
  // token is operator
}

export interface IndexCompoundAssignExpression extends BaseNode {
  type: "indexCompoundAssign";
  object: Expression;
  index: Expression;
  operator: Token;
  value: Expression;
  // token is operator
}

export interface GlobalAccessExpression extends BaseNode {
  type: "globalAccess";
  name: Token;
  token?: Token; // The global keyword or marker
}

export interface PrefixIncDecExpression extends BaseNode {
  type: "prefixIncDec";
  operator: Token;
  right: Expression;
  // token is operator
}

export interface PostfixIncDecExpression extends BaseNode {
  type: "postfixIncDec";
  operator: Token;
  left: Expression;
  // token is operator
}

// Add a location interface for more precise location tracking
export interface SourceLocation {
  start: {
    line: number;
    character: number;
  };
  end: {
    line: number;
    character: number;
  };
}

// Update the BaseNode interface to include location
export interface BaseNode {
  token?: Token; // Reference to the primary token for this node
  location?: SourceLocation; // More precise location information
}

// Utility type for combined statement or declaration
export type StatementOrDeclaration = Statement | Declaration;

// Re-export from ast-types for backward compatibility
// You should gradually migrate all types to this file and remove this line
export * from './ast-types';