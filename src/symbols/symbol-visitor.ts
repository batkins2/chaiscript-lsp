import { 
  Ast, Declaration, Expression, FunctionDeclaration, Statement, 
  ClassDeclaration, VarDeclaration, Token, BinaryExpression,
  UnaryExpression, LogicalExpression, CallExpression, AssignExpression,
  GetExpression, SetExpression, NewExpression 
} from '../parser/types';
import { 
  Scope, Symbol, SymbolKind, SymbolLocation, createSymbol,
  createFunctionSymbol, createMethodSymbol, createVariableSymbol,
  createClassSymbol, ParameterInfo
} from './symbol';

/**
 * Symbol collector that traverses the AST to build a symbol table
 */
export class SymbolCollector {
  private currentScope: Scope;
  private globalScope: Scope;
  private uri: string;
  private currentClass: Symbol | null = null;
  
  /**
   * Create a new symbol collector for the given URI
   */
  constructor(uri: string) {
    this.globalScope = new Scope(null, "global", SymbolKind.File);
    this.currentScope = this.globalScope;
    this.uri = uri;
  }

  /**
   * Get the global scope with all collected symbols
   */
  public getGlobalScope(): Scope {
    return this.globalScope;
  }

  /**
   * Visit the entire AST and collect all symbols
   */
  public visitAst(ast: Ast): Scope {
    console.log(`Visiting AST with ${ast.declarations?.length || 0} declarations`);
    
    if (ast.type === "program") {
      // Visit all top-level declarations
      for (const declaration of ast.declarations) {
        this.visit(declaration);
      }
    }
    
    return this.globalScope;
  }

  /**
   * Visit a specific node based on its type
   */
  public visit(node: Declaration | Statement | Expression): void {
    if (!node) return;
    
    if ('type' in node) {
      switch (node.type) {
        case "classDeclaration":
          this.visitClassDeclaration(node as ClassDeclaration);
          break;
        case "functionDeclaration":
          this.visitFunctionDeclaration(node as FunctionDeclaration);
          break;
        // Remove "varDeclaration" case; handle variable declarations using visit()
        case "block":
          if ('statements' in node) {
            for (const stmt of node.statements) {
              this.visit(stmt);
            }
          }
          break;
        case "expressionStatement":
          if ('expression' in node) {
            this.visitExpression(node.expression as Expression);
          }
          break;
        default:
          // For other statement types, check if they have properties to visit
          if ('statements' in node && Array.isArray(node.statements)) {
            for (const stmt of node.statements) {
              this.visit(stmt);
            }
          }
          break;
      }
    }
  }

  /**
   * Visit a variable declaration
   */
  private visitVarDeclaration(node: VarDeclaration, isClassProperty: boolean = false): void {
    console.log(`Visiting var declaration: ${node.name.lexeme}`);
    
    // Create a symbol based on the variable declaration
    const symbolKind = node.isConst ? SymbolKind.Constant : 
                      (isClassProperty ? SymbolKind.Property : SymbolKind.Variable);
    
    let symbol;
    if (isClassProperty) {
      symbol = createSymbol(
        node.name.lexeme,
        symbolKind,
        this.tokenToLocation(node.name)
      );
    } else {
      symbol = createVariableSymbol(
        node.name.lexeme,
        this.tokenToLocation(node.name),
        undefined // We don't have explicit types in ChaiScript
      );
    }
    
    // Add variable to current scope
    this.currentScope.define(symbol);
    
    // If this is a class property and we have a current class, add it to the class's children
    if (isClassProperty && this.currentClass && this.currentClass.children) {
      this.currentClass.children.push(symbol);
    }
    
    // Visit initializer if it exists
    if (node.initializer) {
      this.visitExpression(node.initializer);
    }
  }

  /**
   * Visit a function declaration
   */
  private visitFunctionDeclaration(node: FunctionDeclaration): void {
    console.log(`Visiting function declaration: ${node.name.lexeme} (isMethod: ${!!node.isMethod})`);
    
    // Get the symbol name
    const name = node.name.lexeme;
    
    // Create the right kind of symbol
    const symbol = node.isMethod
      ? createMethodSymbol(name, this.tokenToLocation(node.name))
      : createFunctionSymbol(name, this.tokenToLocation(node.name));
    
    // Add parameters if available
    if (node.params && Array.isArray(node.params)) {
      symbol.parameters = node.params.map(param => ({
        name: param.name.lexeme,
        defaultValue: param.defaultValue ? this.getExpressionText(param.defaultValue) : undefined
      }));
    }
    
    // If this is a method and we have a current class, add it ONLY to the class's children
    if (node.isMethod && this.currentClass && this.currentClass.children) {
      // Add to class children but NOT to current scope
      this.currentClass.children.push(symbol);
    } else {
      // For regular functions, add to current scope
      this.currentScope.define(symbol);
    }
    
    // Create a new scope for the function body
    const previousScope = this.currentScope;
    const functionScope = new Scope(previousScope, name, node.isMethod ? SymbolKind.Method : SymbolKind.Function);
    functionScope.setOwner(symbol);
    this.currentScope = functionScope;
    
    // Add parameters to function scope
    if (node.params) {
      for (const param of node.params) {
        const paramSymbol = createVariableSymbol(
          param.name.lexeme,
          this.tokenToLocation(param.name)
        );
        
        paramSymbol.kind = SymbolKind.Parameter;
        this.currentScope.define(paramSymbol);
      }
    }
    
    // Visit function body
    if (node.body) {
      for (const stmt of node.body) {
        this.visitStatement(stmt);
      }
    }
    
    // Restore the previous scope
    this.currentScope = previousScope;
  }

  /**
   * Visit a class declaration
   */
  private visitClassDeclaration(node: ClassDeclaration): void {
    console.log(`Visiting class: ${node.name.lexeme} with ${node.methods?.length || 0} methods`);
    
    // Create class symbol
    const classSymbol = createClassSymbol(
      node.name.lexeme,
      this.tokenToLocation(node.name)
    );
    
    // Add to current scope
    this.currentScope.define(classSymbol);
    
    // Store the previous class and set this as the current class
    const previousClass = this.currentClass;
    this.currentClass = classSymbol;
    
    // Create a new scope for class members
    const previousScope = this.currentScope;
    const classScope = new Scope(previousScope, classSymbol.name, SymbolKind.Class);
    classScope.setOwner(classSymbol);
    this.currentScope = classScope;
    
    // Visit class attributes
    if (node.attributes && Array.isArray(node.attributes)) {
      for (const attr of node.attributes) {
        this.visitVarDeclaration(attr, true);
      }
    }
    
    // Visit class methods
    if (node.methods && Array.isArray(node.methods)) {
      console.log(`Processing ${node.methods.length} methods in class ${node.name.lexeme}`);
      
      for (const method of node.methods) {
        // Explicitly mark as a method
        method.isMethod = true;
        
        // Process the method declaration
        this.visitFunctionDeclaration(method);
      }
    }
    
    // Restore previous scope and class
    this.currentScope = previousScope;
    this.currentClass = previousClass;
  }

  /**
   * Visit a statement node
   */
  private visitStatement(node: Statement): void {
    if (!node || typeof node !== 'object' || !('type' in node)) {
      return;
    }

    switch (node.type) {
      case "block":
        this.visitBlockStatement(node);
        break;
        
      case "expressionStatement":
        this.visitExpression(node.expression as Expression);
        break;
        
      case "ifStatement":
        this.visitIfStatement(node);
        break;
        
      case "whileStatement":
        this.visitWhileStatement(node);
        break;
        
      case "forStatement":
        this.visitForStatement(node);
        break;
        
      case "forEachStatement":
        this.visitForEachStatement(node);
        break;
        
      case "returnStatement":
        if (node.value) {
          this.visitExpression(node.value);
        }
        break;
        
      case "varDeclaration":
        this.visitVarDeclaration(node as VarDeclaration);
        break;
        
      default:
        // For other types, visit child expressions if they exist
        if ('expression' in node) {
          this.visitExpression(node.expression as Expression);
        } else if ('condition' in node && node.condition) {
          this.visitExpression(node.condition);
        }
    }
  }

  /**
   * Visit a block statement (creates a new scope)
   */
  private visitBlockStatement(node: { type: string; statements: Statement[] }): void {
    // Create new scope for block
    const previousScope = this.currentScope;
    const blockScope = new Scope(previousScope);
    this.currentScope = blockScope;
    
    // Visit block statements
    for (const stmt of node.statements) {
      this.visitStatement(stmt);
    }
    
    // Restore previous scope
    this.currentScope = previousScope;
  }

  /**
   * Visit an if statement
   */
  private visitIfStatement(node: { condition: Expression; thenBranch: Statement; elseBranch?: Statement | null }): void {
    this.visitExpression(node.condition);
    this.visitStatement(node.thenBranch);
    if (node.elseBranch) {
      this.visitStatement(node.elseBranch);
    }
  }

  /**
   * Visit a while statement
   */
  private visitWhileStatement(node: { condition: Expression; body: Statement }): void {
    this.visitExpression(node.condition);
    this.visitStatement(node.body);
  }

  /**
   * Visit a for statement
   */
  private visitForStatement(node: { 
    initializer: Expression | VarDeclaration | null; 
    condition: Expression | null;
    increment: Expression | null; 
    body: Statement 
  }): void {
    // Create new scope for for loop
    const previousScope = this.currentScope;
    const forScope = new Scope(previousScope);
    this.currentScope = forScope;
    
    // Visit initializer, condition, increment
    if (node.initializer) {
      if ('type' in node.initializer && node.initializer.type === 'varDeclaration') {
        this.visitVarDeclaration(node.initializer as VarDeclaration);
      } else {
        this.visitExpression(node.initializer as Expression);
      }
    }
    
    if (node.condition) {
      this.visitExpression(node.condition);
    }
    
    if (node.increment) {
      this.visitExpression(node.increment);
    }
    
    // Visit the body
    this.visitStatement(node.body);
    
    // Restore previous scope
    this.currentScope = previousScope;
  }

  /**
   * Visit a foreach statement
   */
  private visitForEachStatement(node: { variable: Token; iterable: Expression; body: Statement }): void {
    // Create new scope for foreach loop
    const previousScope = this.currentScope;
    const forEachScope = new Scope(previousScope);
    this.currentScope = forEachScope;
    
    // Define the iteration variable in the foreach scope
    const symbol = createVariableSymbol(
      node.variable.lexeme,
      this.tokenToLocation(node.variable)
    );
    
    this.currentScope.define(symbol);
    
    // Visit the iterable
    this.visitExpression(node.iterable);
    
    // Visit the body
    this.visitStatement(node.body);
    
    // Restore previous scope
    this.currentScope = previousScope;
  }

  /**
   * Visit an expression node
   */
  private visitExpression(node: Expression): void {
    if (!node || typeof node !== 'object' || !('type' in node)) {
      return;
    }

    switch (node.type) {
      case "variable":
        // Track reference to a variable
        break;
        
      case "assign":
        this.visitAssignExpression(node as AssignExpression);
        break;
        
      case "binary":
        this.visitBinaryExpression(node as BinaryExpression);
        break;
        
      case "logical":
        this.visitLogicalExpression(node as LogicalExpression);
        break;
        
      case "unary":
        this.visitUnaryExpression(node as UnaryExpression);
        break;
        
      case "call":
        this.visitCallExpression(node as CallExpression);
        break;
        
      case "get":
        this.visitGetExpression(node as GetExpression);
        break;
        
      case "set":
        this.visitSetExpression(node as SetExpression);
        break;
        
      case "grouping":
        if ('expression' in node) {
          this.visitExpression(node.expression);
        }
        break;
        
      case "new":
        this.visitNewExpression(node as NewExpression);
        break;
        
      case "index":
        if ('object' in node && 'index' in node) {
          this.visitExpression(node.object);
          this.visitExpression(node.index);
        }
        break;
        
      case "indexSet":
        if ('object' in node && 'index' in node && 'value' in node) {
          this.visitExpression(node.object);
          this.visitExpression(node.index);
          this.visitExpression(node.value);
        }
        break;
        
      case "array":
        if ('elements' in node && Array.isArray(node.elements)) {
          for (const element of node.elements) {
            this.visitExpression(element);
          }
        }
        break;
        
      case "map":
        if ('keys' in node && Array.isArray(node.keys) && 
            'values' in node && Array.isArray(node.values)) {
          for (let i = 0; i < node.keys.length; i++) {
            this.visitExpression(node.keys[i]);
            this.visitExpression(node.values[i]);
          }
        }
        break;
    }
  }

  /**
   * Visit an assignment expression
   */
  private visitAssignExpression(node: AssignExpression): void {
    // Visit the right side
    if (node.value) {
      this.visitExpression(node.value);
    }
  }

  /**
   * Visit a binary expression
   */
  private visitBinaryExpression(node: BinaryExpression): void {
    if (node.left) this.visitExpression(node.left);
    if (node.right) this.visitExpression(node.right);
  }

  /**
   * Visit a logical expression
   */
  private visitLogicalExpression(node: LogicalExpression): void {
    if (node.left) this.visitExpression(node.left);
    if (node.right) this.visitExpression(node.right);
  }

  /**
   * Visit a unary expression
   */
  private visitUnaryExpression(node: UnaryExpression): void {
    if (node.right) this.visitExpression(node.right);
  }

  /**
   * Visit a function call expression
   */
  private visitCallExpression(node: CallExpression): void {
    // Visit the function being called
    if (node.callee) this.visitExpression(node.callee);
    
    // Visit all arguments
    if (node.arguments && Array.isArray(node.arguments)) {
      for (const arg of node.arguments) {
        this.visitExpression(arg);
      }
    }
  }

  /**
   * Visit a property access expression (obj.prop)
   */
  private visitGetExpression(node: GetExpression): void {
    if (node.object) this.visitExpression(node.object);
  }

  /**
   * Visit a property assignment expression (obj.prop = value)
   */
  private visitSetExpression(node: SetExpression): void {
    if (node.object) this.visitExpression(node.object);
    if (node.value) this.visitExpression(node.value);
  }

  /**
   * Visit a new expression (new ClassName())
   */
  private visitNewExpression(node: NewExpression): void {
    // Visit constructor arguments
    if (node.arguments && Array.isArray(node.arguments)) {
      for (const arg of node.arguments) {
        this.visitExpression(arg);
      }
    }
  }

  /**
   * Convert a token to a symbol location
   */
  private tokenToLocation(token: Token): SymbolLocation {
    return {
      uri: this.uri,
      range: {
        start: { line: token.line - 1, character: token.column || 0 },
        end: { line: token.line - 1, character: (token.column || 0) + token.lexeme.length }
      }
    };
  }

  /**
   * Generate documentation from node attributes or comments
   * This is a placeholder - in a real implementation, you'd extract doc comments
   */
  private generateDocumentation(node: any): string | undefined {
    // In a real implementation, you'd look for doc comments
    // above the declaration and extract them
    return undefined;
  }

  /**
   * Get the range of a node (start and end position)
   */
  private getNodeRange(node: any): { start: { line: number; character: number }, end: { line: number; character: number } } {
    if (node.name && node.name.line !== undefined && node.name.column !== undefined) {
      // If node has an endToken, use it for the end position
      const start = { line: node.name.line - 1, character: node.name.column || 0 };
      
      if (node.endToken && node.endToken.line !== undefined && node.endToken.column !== undefined) {
        const end = { 
          line: node.endToken.line - 1, 
          character: (node.endToken.column || 0) + (node.endToken.lexeme?.length || 1)
        };
        return { start, end };
      }
      
      // Otherwise, use the name token's length
      const end = { 
        line: node.name.line - 1, 
        character: (node.name.column || 0) + (node.name.lexeme?.length || 1)
      };
      return { start, end };
    }
    
    // Fallback: zero range
    return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  }

  /**
   * Get a string representation of an expression (for default values)
   */
  private getExpressionText(expr: Expression): string | undefined {
    if (!expr) return undefined;
    
    switch (expr.type) {
      case "literal":
        return expr.value !== null ? String(expr.value) : "null";
      case "variable":
        return expr.name.lexeme;
      case "binary":
        return `${this.getExpressionText(expr.left)} ${expr.operator.lexeme} ${this.getExpressionText(expr.right)}`;
      case "unary":
        return `${expr.operator.lexeme}${this.getExpressionText(expr.right)}`;
      default:
        return "...";  // Default for complex expressions
    }
  }

  /**
   * Visit an attribute declaration (class property)
   */
  private visitAttributeDeclaration(node: VarDeclaration, classSymbol: Symbol): void {
    // Mark as a property
    const propertySymbol = createSymbol(
      node.name.lexeme,
      SymbolKind.Property,
      this.tokenToLocation(node.name)
    );
    
    // Add to class scope and class symbol children
    this.currentScope.define(propertySymbol);
    
    if (!classSymbol.children) {
      classSymbol.children = [];
    }
    classSymbol.children.push(propertySymbol);
    
    // Visit initializer if it exists
    if (node.initializer) {
      this.visitExpression(node.initializer);
    }
  }
}