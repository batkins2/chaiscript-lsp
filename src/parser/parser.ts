import { Token, TokenType, StatementOrDeclaration } from './types';
import { 
  Ast, Declaration, VarDeclaration, FunctionDeclaration, Statement, 
  ExpressionStatement, IfStatement, WhileStatement, ReturnStatement, 
  Expression, ClassDeclaration 
} from './types';

export class Parser {
  private tokens: Token[] = [];
  private current = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;

    // Debug: Print all tokens
  console.log("Tokens:", this.tokens.map(t => ({
    type: TokenType[t.type],
    lexeme: t.lexeme,
    line: t.line,
    column: t.column
  })));
  }

  parse(): Ast {
    try {
      return this.program();
    } catch (error) {
      console.error("Parse error:", error);
      // Return an error AST with empty declarations array
      return { 
        type: "error", 
        message: error instanceof Error ? error.message : String(error),
        declarations: [] 
      };
    }
  }

  private recoverDeclarations(): Declaration[] {
    return [];
  }

  // Core parsing methods
  private program(): Ast {
    const declarations: any[] = [];
    
    while (!this.isAtEnd()) {
      try {
        const decl = this.declaration();
        declarations.push(decl);
      } catch (error) {
        this.synchronize();
        if (!this.isAtEnd()) {
          continue;
        }
        break;
      }
    }
    
    // Simple filter without type predicate
    const filteredDeclarations = declarations.filter(decl => 
      decl && typeof decl === 'object' && 'type' in decl && (
        decl.type === "classDeclaration" ||
        decl.type === "varDeclaration" ||
        decl.type === "functionDeclaration"
      )
    );
    
    return { type: "program", declarations: filteredDeclarations };
  }

  private declaration(): Declaration | Statement {
    // Handle global variables
    if (this.match(TokenType.GLOBAL)) {
      return this.globalVarDeclaration();
    }
    
    if (this.match(TokenType.CLASS)) {
      return this.classDeclaration();
    }
    
    if (this.match(TokenType.VAR, TokenType.CONST, TokenType.AUTO)) {
      return this.varDeclaration();
    }
    
    if (this.match(TokenType.FUNCTION)) {
      return this.functionDeclaration();
    }
    
    if (this.match(TokenType.DEF)) {
      return this.methodDeclaration();
    }
    
    return this.statement();
  }

  private globalVarDeclaration(): VarDeclaration {
    const name = this.consume(TokenType.IDENTIFIER, "Expect variable name after 'global'.");
    
    let initializer: Expression | null = null;
    if (this.match(TokenType.EQUAL)) {
      initializer = this.expression();
    }
    
    this.consumeOptionalSemicolon();
    return { 
      type: "varDeclaration", 
      name, 
      initializer,
      isGlobal: true
    };
  }

  // ChaiScript-specific declarations
  // (removed duplicate implementation)

  private methodDeclaration(): FunctionDeclaration {
  // The 'def' keyword has already been matched
  const name = this.consume(TokenType.IDENTIFIER, "Expect method name.");
  
  this.consume(TokenType.LEFT_PAREN, "Expect '(' after method name.");
  const params = this.parameters();
  this.consume(TokenType.RIGHT_PAREN, "Expect ')' after parameters.");
  
  this.consume(TokenType.LEFT_BRACE, "Expect '{' before method body.");
  const body = this.block();
  
  // Set isMethod to true for all methods defined with 'def'
  return { 
    type: "functionDeclaration", 
    name, 
    params, 
    body, 
    isMethod: true 
  };
}

  // Helper to parse function/method parameters
  private parameters(): { name: Token; defaultValue?: Expression }[] {
    const params: { name: Token; defaultValue?: Expression }[] = [];
    if (!this.check(TokenType.RIGHT_PAREN)) {
      do {
        const paramToken = this.consume(TokenType.IDENTIFIER, "Expect parameter name.");
        let defaultValue: Expression | undefined = undefined;
        if (this.match(TokenType.EQUAL)) {
          defaultValue = this.expression();
        }
        params.push({ name: paramToken, ...(defaultValue ? { defaultValue } : {}) });
      } while (this.match(TokenType.COMMA));
    }
    return params;
  }

// In the classDeclaration method:
private classDeclaration(): ClassDeclaration {
  
  // Skip the 'class' keyword
  const name = this.consume(TokenType.IDENTIFIER, "Expect class name.");
  
  // Handle inheritance
  let superClass: Expression | undefined = undefined;
  if (this.match(TokenType.COLON)) {
    superClass = this.expression();
  }
  
  this.consume(TokenType.LEFT_BRACE, "Expect '{' before class body.");
  
  const methods: FunctionDeclaration[] = [];
  const attributes: VarDeclaration[] = [];
  
  while (!this.check(TokenType.RIGHT_BRACE) && !this.isAtEnd()) {
    // Class members can be methods (def) or attributes (var/const/attr)
    if (this.match(TokenType.DEF, TokenType.FUNCTION)) {
      methods.push(this.methodDeclaration());
    } else if (this.match(TokenType.VAR, TokenType.CONST, TokenType.ATTR)) {
      attributes.push(this.varDeclaration());
    } else {
      throw this.error(this.peek(), "Expect method or attribute declaration.");
    }
  }
  
  this.consume(TokenType.RIGHT_BRACE, "Expect '}' after class body.");
  
  return {
    type: "classDeclaration",
    name: name,
    methods: methods,
    attributes: attributes,
    superClass: superClass
  };
}

  // Standard declarations
  private varDeclaration(): VarDeclaration {
    const name = this.consume(TokenType.IDENTIFIER, "Expect variable name.");
    
    let initializer = null;
    if (this.match(TokenType.EQUAL)) {
      if (this.check(TokenType.SEMICOLON)) {
        throw this.error(this.peek(), "Missing initializer after '=' in variable declaration.");
      }
      initializer = this.expression();
    }
    
    this.consumeOptionalSemicolon();
    return { type: "varDeclaration", name, initializer };
  }

  private functionDeclaration(): FunctionDeclaration {
    const name = this.consume(TokenType.IDENTIFIER, "Expect function name.");
    
    this.consume(TokenType.LEFT_PAREN, "Expect '(' after function name.");
    const params: { name: Token; defaultValue?: Expression }[] = [];
    
    if (!this.check(TokenType.RIGHT_PAREN)) {
      do {
        const paramToken = this.consume(TokenType.IDENTIFIER, "Expect parameter name.");
        params.push({ name: paramToken });
      } while (this.match(TokenType.COMMA));
    }
    
    this.consume(TokenType.RIGHT_PAREN, "Expect ')' after parameters.");
    this.consume(TokenType.LEFT_BRACE, "Expect '{' before function body.");
    
    const body = this.block();
    
    return { type: "functionDeclaration", name, params, body };
  }

  // Statements
  private statement(): Statement {
    if (this.match(TokenType.IF)) {
      return this.ifStatement();
    }
    if (this.match(TokenType.WHILE)) {
      return this.whileStatement();
    }
    if (this.match(TokenType.FOR)) {
      return this.forStatement();
    }
    if (this.match(TokenType.RETURN)) {
      return this.returnStatement();
    }
    if (this.match(TokenType.LEFT_BRACE)) {
      return { type: "block", statements: this.block() };
    }
    
    return this.expressionStatement();
  }

 private block(): Statement[] {
  const statements: Statement[] = [];
  
  // Allow empty blocks
  if (this.check(TokenType.RIGHT_BRACE)) {
    this.advance();
    return statements;
  }
  
  while (!this.check(TokenType.RIGHT_BRACE) && !this.isAtEnd()) {
    try {
      const stmt = this.declaration();
      if ('type' in stmt) { // Check if valid statement
        statements.push(stmt as Statement);
      }
    } catch (error) {
      // Try to recover and continue parsing
      this.synchronize();
      if (this.check(TokenType.RIGHT_BRACE)) break;
    }
  }
  
  this.consume(TokenType.RIGHT_BRACE, "Expect '}' after block.");
  return statements;
}

  private ifStatement(): IfStatement {
    this.consume(TokenType.LEFT_PAREN, "Expect '(' after 'if'.");
    const condition = this.expression();
    this.consume(TokenType.RIGHT_PAREN, "Expect ')' after if condition.");
    
    const thenBranch = this.statement();
    let elseBranch = null;
    
    if (this.match(TokenType.ELSE)) {
      elseBranch = this.statement();
    }
    
    return { type: "ifStatement", condition, thenBranch, elseBranch };
  }

  private whileStatement(): WhileStatement {
    this.consume(TokenType.LEFT_PAREN, "Expect '(' after 'while'.");
    const condition = this.expression();
    this.consume(TokenType.RIGHT_PAREN, "Expect ')' after condition.");
    const body = this.statement();
    
    return { type: "whileStatement", condition, body };
  }

  private forStatement(): Statement {
    this.consume(TokenType.LEFT_PAREN, "Expect '(' after 'for'.");
    
    // Check if it's a variable declaration or a for-each loop
    if (this.match(TokenType.VAR, TokenType.CONST, TokenType.AUTO)) {
      // C-style for loop with initializer
      const keyword = this.previous();
      const name = this.consume(TokenType.IDENTIFIER, "Expect variable name.");
      
      let initializer: Expression | null = null;
      if (this.match(TokenType.EQUAL)) {
        initializer = this.expression();
      }
      
      // First semicolon
      this.consume(TokenType.SEMICOLON, "Expect ';' after loop initializer.");
      
      // Condition
      let condition: Expression | null = null;
      if (!this.check(TokenType.SEMICOLON)) {
        condition = this.expression();
      }
      this.consume(TokenType.SEMICOLON, "Expect ';' after loop condition.");
      
      // Increment
      let increment: Expression | null = null;
      if (!this.check(TokenType.RIGHT_PAREN)) {
        increment = this.expression();
      }
      
      this.consume(TokenType.RIGHT_PAREN, "Expect ')' after for clauses.");
      
      // Parse the body
      const body = this.statement();
      
      // Create initializer as a var declaration
      const initialDecl: VarDeclaration = {
        type: "varDeclaration",
        name,
        initializer,
        isConst: keyword.type === TokenType.CONST
      };
      
      return {
        type: "forStatement",
        initializer: initialDecl,
        condition,
        increment,
        body
      };
    } else if (this.check(TokenType.IDENTIFIER)) {
      // Could be a for-each loop or a for loop with an expression initializer
      const variable = this.consume(TokenType.IDENTIFIER, "Expect variable name.");
      
      if (this.match(TokenType.COLON)) {
        // This is a foreach loop
        const iterable = this.expression();
        this.consume(TokenType.RIGHT_PAREN, "Expect ')' after for loop condition.");
        const body = this.statement();
        
        return { type: "forEachStatement", variable, iterable, body };
      } else {
        // Regular for loop with expression initializer
        let initializer: Expression | null = null;
        
        if (this.match(TokenType.EQUAL)) {
          // It's an assignment
          const value = this.expression();
          initializer = { type: "assign", name: variable, value };
        } else {
          // Just a variable reference
          initializer = { type: "variable", name: variable };
        }
        
        // First semicolon
        this.consume(TokenType.SEMICOLON, "Expect ';' after loop initializer.");
        
        // Condition
        let condition: Expression | null = null;
        if (!this.check(TokenType.SEMICOLON)) {
          condition = this.expression();
        }
        this.consume(TokenType.SEMICOLON, "Expect ';' after loop condition.");
        
        // Increment
        let increment: Expression | null = null;
        if (!this.check(TokenType.RIGHT_PAREN)) {
          increment = this.expression();
        }
        
        this.consume(TokenType.RIGHT_PAREN, "Expect ')' after for clauses.");
        
        // Parse the body
        const body = this.statement();
        
        return {
          type: "forStatement",
          initializer,
          condition,
          increment,
          body
        };
      }
    } else if (this.match(TokenType.SEMICOLON)) {
      // For loop with no initializer
      let condition: Expression | null = null;
      if (!this.check(TokenType.SEMICOLON)) {
        condition = this.expression();
      }
      this.consume(TokenType.SEMICOLON, "Expect ';' after loop condition.");
      
      let increment: Expression | null = null;
      if (!this.check(TokenType.RIGHT_PAREN)) {
        increment = this.expression();
      }
      
      this.consume(TokenType.RIGHT_PAREN, "Expect ')' after for clauses.");
      const body = this.statement();
      
      return {
        type: "forStatement",
        initializer: null,
        condition,
        increment,
        body
      };
    }
    
    throw this.error(this.peek(), "Expected valid for loop syntax.");
  }

  private returnStatement(): ReturnStatement {
    const keyword = this.previous();
    
    let value = null;
    if (!this.check(TokenType.SEMICOLON)) {
      value = this.expression();
    }

    this.consumeOptionalSemicolon();
    return { type: "returnStatement", keyword, value };
  }

  private expressionStatement(): ExpressionStatement {
    const expr = this.expression();
    this.consumeOptionalSemicolon();
    return { type: "expressionStatement", expression: expr };
  }

  // Expression parsing
  private expression(): Expression {
    return this.assignment();
  }

  private assignment(): Expression {
    const expr = this.logicOr();
    
    if (this.match(TokenType.EQUAL)) {
      const value = this.assignment();
      
      if (expr.type === "variable") {
        return { type: "assign", name: expr.name, value };
      } else if (expr.type === "get") {
        // Property assignment (this.x = [])
        return { type: "set", object: expr.object, name: expr.name, value };
      } else if (expr.type === "index") {
        // Array/map element assignment (arr[0] = value)
        return { 
          type: "indexSet", 
          object: expr.object, 
          index: expr.index, 
          value 
        };
      }
      
      this.error(this.previous(), "Invalid assignment target.");
    }
    
    // Compound assignment operators
    if (this.match(TokenType.PLUS_EQUAL, TokenType.MINUS_EQUAL, 
                  TokenType.STAR_EQUAL, TokenType.SLASH_EQUAL,
                  TokenType.PERCENT_EQUAL)) {
      const operator = this.previous();
      const value = this.assignment();
      
      if (expr.type === "variable") {
        return { 
          type: "compoundAssign", 
          name: expr.name, 
          operator, 
          value 
        };
      } else if (expr.type === "get") {
        // Handle property compound assignment (this.count += 1)
        return { 
          type: "propertyCompoundAssign", 
          object: expr.object,
          name: expr.name,
          operator, 
          value 
        };
      } else if (expr.type === "index") {
        // Handle indexed compound assignment (array[i] += 1)
        return {
          type: "indexCompoundAssign",
          object: expr.object,
          index: expr.index,
          operator,
          value
        };
      }
      
      this.error(operator, "Invalid assignment target.");
    }
    
    return expr;
  }

  private logicAnd(): Expression {
    let expr = this.equality();
    
    // Use AMPERSAND_AMPERSAND instead of AND
    while (this.match(TokenType.AMPERSAND_AMPERSAND)) {
      const operator = this.previous();
      const right = this.equality();
      expr = { type: "logical", left: expr, operator, right };
    }
    
    return expr;
  }

  private logicOr(): Expression {
    let expr = this.logicAnd();
    
    // Use PIPE_PIPE instead of OR
    while (this.match(TokenType.PIPE_PIPE)) {
      const operator = this.previous();
      const right = this.logicAnd();
      expr = { type: "logical", left: expr, operator, right };
    }
    
    return expr;
  }

  private equality(): Expression {
    let expr = this.comparison();

    while (this.match(TokenType.BANG_EQUAL, TokenType.EQUAL_EQUAL)) {
      const operator = this.previous();
      const right = this.comparison();
      expr = { type: "binary", left: expr, operator, right };
    }

    return expr;
  }

  private comparison(): Expression {
    let expr = this.term();

    while (this.match(TokenType.GREATER, TokenType.GREATER_EQUAL, TokenType.LESS, TokenType.LESS_EQUAL)) {
      const operator = this.previous();
      const right = this.term();
      expr = { type: "binary", left: expr, operator, right };
    }

    return expr;
  }

  private term(): Expression {
    let expr = this.factor();

    while (this.match(TokenType.MINUS, TokenType.PLUS)) {
      const operator = this.previous();
      const right = this.factor();
      expr = { type: "binary", left: expr, operator, right };
    }

    return expr;
  }

  private factor(): Expression {
    let expr = this.unary();

    while (this.match(TokenType.SLASH, TokenType.STAR, TokenType.PERCENT)) {
      const operator = this.previous();
      const right = this.unary();
      expr = { type: "binary", left: expr, operator, right };
    }

    return expr;
  }

  private unary(): Expression {
    // Handle prefix increment/decrement: ++x, --x
    if (this.match(TokenType.PLUS_PLUS, TokenType.MINUS_MINUS)) {
      const operator = this.previous();
      const right = this.unary();
      
      // Make sure it's a valid target
      if (right.type !== "variable" && right.type !== "get" && right.type !== "index") {
        this.error(operator, "Invalid increment/decrement target.");
      }
      
      return { type: "prefixIncDec", operator, right };
    }

    if (this.match(TokenType.BANG, TokenType.MINUS)) {
      const operator = this.previous();
      const right = this.unary();
      return { type: "unary", operator, right };
    }

    return this.postfix();
}

// New method for handling postfix operators
private postfix(): Expression {
  let expr = this.call();
  
  // Handle postfix increment/decrement: x++, x--
  if (this.match(TokenType.PLUS_PLUS, TokenType.MINUS_MINUS)) {
    const operator = this.previous();
    
    // Make sure it's a valid target
    if (expr.type !== "variable" && expr.type !== "get" && expr.type !== "index") {
      this.error(operator, "Invalid increment/decrement target.");
    }
    
    return { type: "postfixIncDec", operator, left: expr };
  }
  
  return expr;
}

  private call(): Expression {
    let expr = this.primary();
    
    while (true) {
      if (this.match(TokenType.LEFT_PAREN)) {
        expr = this.finishCall(expr);
      } else if (this.match(TokenType.DOT)) {
        const name = this.consume(TokenType.IDENTIFIER, "Expect property name after '.'.");
        expr = { type: "get", object: expr, name };
      } else if (this.match(TokenType.LEFT_BRACKET)) {
        const index = this.expression();
        this.consume(TokenType.RIGHT_BRACKET, "Expect ']' after index.");
        expr = { type: "index", object: expr, index };
      } else {
        break;
      }
    }
    
    // Don't return directly, let postfix() handle it
    return expr;
  }

  private finishCall(callee: Expression): Expression {
    const args: Expression[] = [];
    
    if (!this.check(TokenType.RIGHT_PAREN)) {
      do {
        if (args.length >= 255) {
          this.error(this.peek(), "Cannot have more than 255 arguments.");
        }
        args.push(this.expression());
      } while (this.match(TokenType.COMMA));
    }
    
    const paren = this.consume(TokenType.RIGHT_PAREN, "Expect ')' after arguments.");
    
    return { type: "call", callee, paren, arguments: args };
  }

  private primary(): Expression {
    if (this.match(TokenType.GLOBAL)) {
      // Handle global access
      this.consume(TokenType.DOT, "Expect '.' after 'global'.");
      const name = this.consume(TokenType.IDENTIFIER, "Expect variable name after 'global.'");
      return { type: "globalAccess", name };
    }
    
    // Add support for 'this'
    if (this.match(TokenType.THIS)) {
      return { type: "this", keyword: this.previous() };
    }
    
    if (this.match(TokenType.TRUE)) return { type: "literal", value: true };
    if (this.match(TokenType.FALSE)) return { type: "literal", value: false };
    if (this.match(TokenType.NULL)) return { type: "literal", value: null };
    if (this.match(TokenType.NUMBER, TokenType.STRING)) {
      return { type: "literal", value: this.previous().literal };
    }
    if (this.match(TokenType.IDENTIFIER)) {
      return { type: "variable", name: this.previous() };
    }
    if (this.match(TokenType.LEFT_PAREN)) {
      const expr = this.expression();
      this.consume(TokenType.RIGHT_PAREN, "Expect ')' after expression.");
      return { type: "grouping", expression: expr };
    }
    if (this.match(TokenType.LEFT_BRACKET)) {
      // Handle array literal: []
      if (this.check(TokenType.RIGHT_BRACKET)) {
        this.advance(); // Consume the closing bracket
        return { type: "array", elements: [] };
      }
      
      // Handle non-empty array
      const elements: Expression[] = [];
      
      if (!this.check(TokenType.RIGHT_BRACKET)) {
        do {
          elements.push(this.expression());
        } while (this.match(TokenType.COMMA) && !this.check(TokenType.RIGHT_BRACKET));
      }
      
      this.consume(TokenType.RIGHT_BRACKET, "Expect ']' after array elements.");
      return { type: "array", elements };
    }

    throw this.error(this.peek(), "Expect expression.");
  }

  // Helper methods
  private match(...types: TokenType[]): boolean {
    for (const type of types) {
      if (this.check(type)) {
        this.advance();
        return true;
      }
    }
    return false;
  }

  private check(type: TokenType): boolean {
    if (this.isAtEnd()) return false;
    return this.peek().type === type;
  }

  private advance(): Token {
    if (!this.isAtEnd()) this.current++;
    return this.previous();
  }

  private isAtEnd(): boolean {
    return this.peek().type === TokenType.EOF;
  }

  private peek(): Token {
    return this.tokens[this.current];
  }

  private previous(): Token {
    return this.tokens[this.current - 1];
  }

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) return this.advance();
    throw this.error(this.peek(), message);
  }

  private consumeOrSkip(type: TokenType, message: string): Token | null {
    if (this.check(type)) return this.advance();
    // Just log the error but don't fail
    console.warn(message);
    return null;
  }

  // Replace consumeOrSkip with a method that silently accepts optional semicolons
  private consumeOptionalSemicolon(): void {
    // If there's a semicolon, consume it; otherwise do nothing
    this.match(TokenType.SEMICOLON);
  }

  private error(token: Token, message: string): Error {
    const position = `at line ${token.line}, column ${token.column || 0}`;
  const errorMsg = token.type === TokenType.EOF 
    ? `Error ${position}: ${message}` 
    : `Error ${position} at '${token.lexeme}': ${message}`;
  
  console.error(errorMsg);
  return new Error(errorMsg);
  }

  private synchronize(): void {
    this.advance();
    
    while (!this.isAtEnd()) {
      if (this.previous().type === TokenType.SEMICOLON) return;

      switch (this.peek().type) {
        case TokenType.CLASS:
        case TokenType.DEF:
        case TokenType.FUNCTION:
        case TokenType.VAR:
        case TokenType.CONST:
        case TokenType.FOR:
        case TokenType.IF:
        case TokenType.WHILE:
        case TokenType.RETURN:
        case TokenType.LEFT_BRACE:
          return;
      }
      
      this.advance();
    }
  }
}