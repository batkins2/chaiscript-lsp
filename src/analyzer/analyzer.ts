import { 
  Ast, Declaration, Expression, Statement, Token, TokenType, 
  VarDeclaration, FunctionDeclaration, ClassDeclaration,
  StatementOrDeclaration, BinaryExpression, UnaryExpression, 
  LogicalExpression, CallExpression, AssignExpression,
  GetExpression, SetExpression, IndexExpression, 
  VariableExpression, ThisExpression, NewExpression, SuperExpression
} from '../parser/types';
import { Scope, Symbol, SymbolKind } from '../symbols/symbol';
import { SymbolProvider } from '../symbols/symbol-provider-class';

export interface Diagnostic {
  message: string;
  severity: DiagnosticSeverity;
  range: {
    start: { line: number; character: number; };
    end: { line: number; character: number; };
  };
  code?: string;
  source?: string;
}

export enum DiagnosticSeverity {
  Error = 1,
  Warning = 2,
  Information = 3,
  Hint = 4
}

/**
 * ChaiScript code analyzer for detecting semantic errors and providing warnings
 */
export class Analyzer {
  private symbolProvider: SymbolProvider;
  private uri: string;
  private diagnostics: Diagnostic[] = [];
  private definedSymbols: Map<string, Token> = new Map();
  private usedSymbols: Set<string> = new Set();
  private currentClass: ClassDeclaration | null = null;
  private currentFunction: FunctionDeclaration | null = null;
  private functionReturnPaths: Map<string, boolean> = new Map();
  
  constructor(symbolProvider: SymbolProvider) {
    this.symbolProvider = symbolProvider;
    this.uri = '';
  }

  /**
   * Analyze an AST and return diagnostics
   */
  public analyze(uri: string, ast: Ast): Diagnostic[] {
    this.uri = uri;
    this.diagnostics = [];
    this.definedSymbols = new Map();
    this.usedSymbols = new Set();
    this.functionReturnPaths = new Map();
    this.currentClass = null;
    this.currentFunction = null;
    
    if (ast.type === 'program') {
      // First pass: collect all global symbols for forward references
      this.collectGlobalSymbols(ast.declarations);
      
      // Second pass: detailed analysis
      for (const declaration of ast.declarations) {
        this.analyzeDeclaration(declaration);
      }
      
      // Final checks
      this.checkUnusedSymbols();
      this.checkFunctionReturns();
    }
    
    return this.diagnostics;
  }
  
  /**
   * First pass: collect global symbols to allow forward references
   */
  private collectGlobalSymbols(declarations: Declaration[]): void {
    for (const decl of declarations) {
      if (decl.type === 'functionDeclaration') {
        this.definedSymbols.set(decl.name.lexeme, decl.name);
      } else if (decl.type === 'varDeclaration') {
        this.definedSymbols.set(decl.name.lexeme, decl.name);
      } else if (decl.type === 'classDeclaration') {
        this.definedSymbols.set(decl.name.lexeme, decl.name);
      }
    }
  }
  
  /**
   * Analyze a declaration node
   */
  private analyzeDeclaration(declaration: StatementOrDeclaration): void {
    if (!declaration || typeof declaration !== 'object' || !('type' in declaration)) {
      return;
    }

    switch (declaration.type) {
      case 'varDeclaration':
        this.analyzeVarDeclaration(declaration);
        break;
        
      case 'functionDeclaration':
        this.analyzeFunctionDeclaration(declaration);
        break;
        
      case 'classDeclaration':
        this.analyzeClassDeclaration(declaration);
        break;
        
      default:
        this.analyzeStatement(declaration as Statement);
        break;
    }
  }
  
  /**
   * Analyze a variable declaration
   */
  private analyzeVarDeclaration(declaration: VarDeclaration): void {
    // Check for redefinition in the same scope
    if (this.isLocalRedefinition(declaration.name.lexeme)) {
      this.addDiagnostic({
        message: `Variable '${declaration.name.lexeme}' is already defined in this scope`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(declaration.name)
      });
    } else {
      // Add to defined symbols if not a redefinition
      this.definedSymbols.set(declaration.name.lexeme, declaration.name);
    }
    
    // Check if initializer exists for non-class member variables
    if (!declaration.initializer && !this.currentClass) {
      this.addDiagnostic({
        message: `Variable '${declaration.name.lexeme}' is declared but has no initializer`,
        severity: DiagnosticSeverity.Warning,
        range: this.tokenToRange(declaration.name)
      });
    } 
    
    // Analyze the initializer if it exists
    if (declaration.initializer) {
      this.analyzeExpression(declaration.initializer);
      
      // Type checking (if types are available)
      this.checkTypeCompatibility(declaration, declaration.initializer);
    }
  }
  
  /**
   * Analyze a function declaration
   */
  private analyzeFunctionDeclaration(declaration: FunctionDeclaration): void {
    const prevFunction = this.currentFunction;
    this.currentFunction = declaration;
    
    // Check for redefinition in the same scope (except for class methods)
    if (!declaration.isMethod && this.isLocalRedefinition(declaration.name.lexeme)) {
      this.addDiagnostic({
        message: `Function '${declaration.name.lexeme}' is already defined in this scope`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(declaration.name)
      });
    } else {
      // Add to defined symbols
      this.definedSymbols.set(declaration.name.lexeme, declaration.name);
    }
    
    // Check for empty function body
    if (declaration.body.length === 0) {
      this.addDiagnostic({
        message: `Function '${declaration.name.lexeme}' has an empty body`,
        severity: DiagnosticSeverity.Warning,
        range: this.tokenToRange(declaration.name)
      });
    }
    
    // Check for parameters
    this.analyzeParameters(declaration);
    
    // Create a new scope for parameters
    const paramScope = new Map<string, Token>();
    for (const param of declaration.params) {
      paramScope.set(param.name.lexeme, param.name);
    }
    
    // Track function for return analysis
    this.functionReturnPaths.set(declaration.name.lexeme, false);
    
    // Analyze function body
    const bodyHasReturn = this.analyzeStatements(declaration.body, paramScope);
    
    // Update return paths if body definitely returns
    if (bodyHasReturn) {
      this.functionReturnPaths.set(declaration.name.lexeme, true);
    }
    
    // Restore previous function context
    this.currentFunction = prevFunction;
  }
  
  /**
   * Analyze a class declaration
   */
  private analyzeClassDeclaration(declaration: ClassDeclaration): void {
    // Store previous class and set current
    const prevClass = this.currentClass;
    this.currentClass = declaration;
    
    // Add class name to defined symbols
    this.definedSymbols.set(declaration.name.lexeme, declaration.name);
    
    // Check superclass if present
    if (declaration.superClass) {
      this.analyzeExpression(declaration.superClass);
      this.checkValidSuperClass(declaration);
    }
    
    // Check for attributes with the same name
    const attributeNames = new Set<string>();
    if (declaration.attributes) {
      for (const attr of declaration.attributes) {
        if (attributeNames.has(attr.name.lexeme)) {
          this.addDiagnostic({
            message: `Class '${declaration.name.lexeme}' has duplicate attribute '${attr.name.lexeme}'`,
            severity: DiagnosticSeverity.Error,
            range: this.tokenToRange(attr.name)
          });
        } else {
          attributeNames.add(attr.name.lexeme);
        }
        
        // Analyze the attribute
        this.analyzeVarDeclaration(attr);
      }
    }
    
    // Check for methods with the same name
    const methodNames = new Set<string>();
    for (const method of declaration.methods) {
      if (methodNames.has(method.name.lexeme)) {
        this.addDiagnostic({
          message: `Class '${declaration.name.lexeme}' has duplicate method '${method.name.lexeme}'`,
          severity: DiagnosticSeverity.Error,
          range: this.tokenToRange(method.name)
        });
      } else {
        methodNames.add(method.name.lexeme);
      }
      
      // Analyze the method
      this.analyzeFunctionDeclaration(method);
    }
    
    // Check for required methods for specific class names (optional)
    this.checkRequiredMethods(declaration);
    
    // Restore previous class
    this.currentClass = prevClass;
  }
  
  /**
   * Analyze parameters of a function
   */
  private analyzeParameters(declaration: FunctionDeclaration): void {
    const paramNames = new Set<string>();
    
    // Check for duplicate parameter names
    for (const param of declaration.params) {
      if (paramNames.has(param.name.lexeme)) {
        this.addDiagnostic({
          message: `Duplicate parameter name '${param.name.lexeme}'`,
          severity: DiagnosticSeverity.Error,
          range: this.tokenToRange(param.name)
        });
      } else {
        paramNames.add(param.name.lexeme);
      }
      
      // Check default values if present
      if (param.defaultValue) {
        this.analyzeExpression(param.defaultValue);
      }
    }
    
    // Check parameter usage in the function body
    this.checkParameterUsage(declaration);
  }
  
  /**
   * Check that all parameters are used in the function body
   */
  private checkParameterUsage(declaration: FunctionDeclaration): void {
    // Create sets of parameter names and used parameters
    const paramNames = new Set(declaration.params.map(p => p.name.lexeme));
    const usedParams = new Set<string>();
    
    // Find all parameters used in the body
    for (const stmt of declaration.body) {
      this.findUsedParameters(stmt, usedParams);
    }
    
    // Check for unused parameters
    for (const param of paramNames) {
      if (!usedParams.has(param) && param !== '_') { // Skip underscore (ignore) parameters
        const paramToken = declaration.params.find(p => p.name.lexeme === param)?.name;
        
        if (paramToken) {
          this.addDiagnostic({
            message: `Parameter '${param}' is declared but never used`,
            severity: DiagnosticSeverity.Warning,
            range: this.tokenToRange(paramToken)
          });
        }
      }
    }
  }
  
  /**
   * Analyze a list of statements and check if they definitely return
   * @returns true if the statements definitely return
   */
  private analyzeStatements(statements: Statement[], localScope?: Map<string, Token>): boolean {
    let definitelyReturns = false;
    
    for (const stmt of statements) {
      // If we've already found a return, warn about unreachable code
      if (definitelyReturns) {
        this.addDiagnostic({
          message: `Unreachable code detected`,
          severity: DiagnosticSeverity.Warning,
          range: this.getStatementRange(stmt)
        });
      }
      
      // Analyze the statement
      const stmtReturns = this.analyzeStatement(stmt, localScope);
      
      // Update whether we definitely return
      if (stmtReturns) {
        definitelyReturns = true;
      }
    }
    
    return definitelyReturns;
  }
  
  /**
   * Analyze a statement
   * @returns true if the statement definitely returns
   */
  private analyzeStatement(statement: Statement, localScope?: Map<string, Token>): boolean {
    if (!statement || typeof statement !== 'object' || !('type' in statement)) {
      return false;
    }

    switch (statement.type) {
      case 'block':
        return this.analyzeStatements(statement.statements, localScope);
        
      case 'expressionStatement':
        this.analyzeExpression(statement.expression, localScope);
        return false;
        
      case 'ifStatement':
        return this.analyzeIfStatement(statement, localScope);
        
      case 'whileStatement':
        return this.analyzeWhileStatement(statement, localScope);
        
      case 'forStatement':
        return this.analyzeForStatement(statement, localScope);
        
      case 'forEachStatement':
        return this.analyzeForEachStatement(statement, localScope);
        
      case 'switchStatement':
        return this.analyzeSwitchStatement(statement, localScope);
        
      case 'returnStatement':
        this.analyzeReturnStatement(statement, localScope);
        return true;
        
      case 'breakStatement':
      case 'continueStatement':
        // Nothing special to analyze for break/continue
        return false;
        
      case 'tryCatchStatement':
        return this.analyzeTryCatchStatement(statement, localScope);
        
      default:
        return false;
    }
  }
  
  /**
   * Analyze an if statement
   * @returns true if both branches definitely return
   */
  private analyzeIfStatement(statement: Statement & { 
    condition: Expression; 
    thenBranch: Statement; 
    elseBranch: Statement | null 
  }, localScope?: Map<string, Token>): boolean {
    this.analyzeExpression(statement.condition, localScope);
    
    const thenReturns = this.analyzeStatement(statement.thenBranch, localScope);
    
    // If there's no else branch, we don't definitely return
    if (!statement.elseBranch) {
      return false;
    }
    
    const elseReturns = this.analyzeStatement(statement.elseBranch, localScope);
    
    // Only if both branches return do we definitely return
    return thenReturns && elseReturns;
  }
  
  /**
   * Analyze a while statement
   */
  private analyzeWhileStatement(statement: Statement & { 
    condition: Expression; 
    body: Statement 
  }, localScope?: Map<string, Token>): boolean {
    this.analyzeExpression(statement.condition, localScope);
    this.analyzeStatement(statement.body, localScope);
    
    // While loops don't guarantee a return (they might never execute)
    return false;
  }
  
  /**
   * Analyze a for statement
   */
  private analyzeForStatement(statement: Statement & { 
    initializer: VarDeclaration | Expression | null; 
    condition: Expression | null;
    increment: Expression | null; 
    body: Statement 
  }, localScope?: Map<string, Token>): boolean {
    // Create a new local scope for for-loop variables
    const forScope = localScope ? new Map(localScope) : new Map<string, Token>();
    
    // Analyze initializer
    if (statement.initializer) {
      if ('type' in statement.initializer && statement.initializer.type === 'varDeclaration') {
        this.analyzeVarDeclaration(statement.initializer as VarDeclaration);
        // Add the variable to local scope
        forScope.set((statement.initializer as VarDeclaration).name.lexeme, 
                    (statement.initializer as VarDeclaration).name);
      } else {
        this.analyzeExpression(statement.initializer as Expression, localScope);
      }
    }
    
    // Analyze condition and increment
    if (statement.condition) {
      this.analyzeExpression(statement.condition, forScope);
    }
    
    if (statement.increment) {
      this.analyzeExpression(statement.increment, forScope);
    }
    
    // Analyze body
    this.analyzeStatement(statement.body, forScope);
    
    // For loops don't guarantee a return
    return false;
  }
  
  /**
   * Analyze a foreach statement
   */
  private analyzeForEachStatement(statement: Statement & {
    variable: Token; 
    iterable: Expression; 
    body: Statement
  }, localScope?: Map<string, Token>): boolean {
    // Create a new scope including the iterator variable
    const forEachScope = localScope ? new Map(localScope) : new Map<string, Token>();
    forEachScope.set(statement.variable.lexeme, statement.variable);
    
    // Analyze the iterable expression
    this.analyzeExpression(statement.iterable, localScope);
    
    // Analyze body with the new scope
    this.analyzeStatement(statement.body, forEachScope);
    
    // Foreach loops don't guarantee a return
    return false;
  }
  
  /**
   * Analyze a switch statement
   */
  private analyzeSwitchStatement(statement: Statement & {
    condition: Expression; 
    cases: { value: Expression | null; statements: Statement[] }[]
  }, localScope?: Map<string, Token>): boolean {
    this.analyzeExpression(statement.condition, localScope);
    
    let allCasesReturn = statement.cases.length > 0;
    let hasDefaultCase = false;
    
    // Analyze each case
    for (const caseItem of statement.cases) {
      // Analyze case value if not default
      if (caseItem.value) {
        this.analyzeExpression(caseItem.value, localScope);
      } else {
        hasDefaultCase = true;
      }
      
      // Analyze case statements
      const caseReturns = this.analyzeStatements(caseItem.statements, localScope);
      
      // Update whether all cases return
      if (!caseReturns) {
        allCasesReturn = false;
      }
    }
    
    // Switch only definitely returns if all cases return AND there's a default case
    return allCasesReturn && hasDefaultCase;
  }
  
  /**
   * Analyze a return statement
   */
  private analyzeReturnStatement(statement: Statement & {
    keyword: Token; 
    value: Expression | null
  }, localScope?: Map<string, Token>): void {
    // If no current function, this is an error
    if (!this.currentFunction) {
      this.addDiagnostic({
        message: `Return statement outside of function`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(statement.keyword)
      });
      return;
    }
    
    // Update function return path
    if (this.currentFunction) {
      this.functionReturnPaths.set(this.currentFunction.name.lexeme, true);
    }
    
    // Analyze return value if present
    if (statement.value) {
      this.analyzeExpression(statement.value, localScope);
    }
    
    // Type checking (if implemented)
    // this.checkReturnTypeCompatibility(statement, this.currentFunction);
  }
  
  /**
   * Analyze a try-catch statement
   */
  private analyzeTryCatchStatement(statement: Statement & {
    tryBlock: Statement; 
    catchVariable: Token | null; 
    catchBlock: Statement | null;
    finallyBlock: Statement | null;
  }, localScope?: Map<string, Token>): boolean {
    // Analyze try block
    const tryReturns = this.analyzeStatement(statement.tryBlock, localScope);
    
    // Default to false for catch block returns
    let catchReturns = false;
    
    // Analyze catch block if present
    if (statement.catchVariable && statement.catchBlock) {
      // Create new scope with catch variable
      const catchScope = localScope ? new Map(localScope) : new Map<string, Token>();
      catchScope.set(statement.catchVariable.lexeme, statement.catchVariable);
      
      // Analyze catch block
      catchReturns = this.analyzeStatement(statement.catchBlock, catchScope);
    }
    
    // Analyze finally block if present
    let finallyReturns = false;
    if (statement.finallyBlock) {
      finallyReturns = this.analyzeStatement(statement.finallyBlock, localScope);
    }
    
    // Try-catch-finally definitely returns if:
    // 1. Finally block definitely returns, OR
    // 2. Both try and catch blocks definitely return (and no finally block)
    return finallyReturns || (tryReturns && catchReturns && !statement.finallyBlock);
  }
  
  /**
   * Analyze an expression
   */
  private analyzeExpression(expression: Expression, localScope?: Map<string, Token>): void {
    if (!expression || typeof expression !== 'object' || !('type' in expression)) {
      return;
    }

    switch (expression.type) {
      case 'variable':
        this.analyzeVariableExpression(expression, localScope);
        break;
        
      case 'assign':
        this.analyzeAssignExpression(expression, localScope);
        break;
        
      case 'binary':
        this.analyzeBinaryExpression(expression, localScope);
        break;
        
      case 'unary':
        this.analyzeUnaryExpression(expression, localScope);
        break;
        
      case 'logical':
        this.analyzeLogicalExpression(expression, localScope);
        break;
        
      case 'call':
        this.analyzeCallExpression(expression, localScope);
        break;
        
      case 'get':
        this.analyzeGetExpression(expression, localScope);
        break;
        
      case 'set':
        this.analyzeSetExpression(expression, localScope);
        break;
        
      case 'index':
        this.analyzeIndexExpression(expression, localScope);
        break;
        
      case 'indexSet':
        this.analyzeIndexSetExpression(expression, localScope);
        break;
        
      case 'grouping':
        this.analyzeExpression(expression.expression, localScope);
        break;
        
      case 'this':
        this.analyzeThisExpression(expression);
        break;
        
      case 'super':
        this.analyzeSuperExpression(expression);
        break;
        
      case 'new':
        this.analyzeNewExpression(expression, localScope);
        break;
        
      case 'array':
        if (expression.elements && Array.isArray(expression.elements)) {
          for (const element of expression.elements) {
            this.analyzeExpression(element, localScope);
          }
        }
        break;
        
      case 'map':
        if (expression.keys && Array.isArray(expression.keys)) {
          for (const key of expression.keys) {
            this.analyzeExpression(key, localScope);
          }
        }
        if (expression.values && Array.isArray(expression.values)) {
          for (const value of expression.values) {
            this.analyzeExpression(value, localScope);
          }
        }
        break;
    }
  }
  
  /**
   * Analyze a variable reference
   */
  private analyzeVariableExpression(expression: VariableExpression, localScope?: Map<string, Token>): void {
    const varName = expression.name.lexeme;
    
    // First check local scope if provided
    if (localScope && localScope.has(varName)) {
      // Variable is in local scope - mark as used
      this.usedSymbols.add(varName);
      return;
    }
    
    // Check global scope
    const symbol = this.symbolProvider.findDefinition(this.uri, varName);
    
    // If we're in a class and don't find the symbol, check if it's a class member
    if (!symbol && this.currentClass) {
      const classMembers = [
        ...(this.currentClass.attributes || []).map(attr => attr.name.lexeme),
        ...this.currentClass.methods.map(method => method.name.lexeme)
      ];
      
      if (classMembers.includes(varName)) {
        // It's a class member - no error
        this.usedSymbols.add(varName);
        return;
      }
    }
    
    // If not found anywhere, report an error
    if (!symbol) {
      this.addDiagnostic({
        message: `Cannot find name '${varName}'`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(expression.name)
      });
    } else {
      // Mark as used
      this.usedSymbols.add(varName);
    }
  }
  
  /**
   * Analyze an assignment expression
   */
  private analyzeAssignExpression(expression: AssignExpression, localScope?: Map<string, Token>): void {
    const assignName = expression.name.lexeme;
    
    // First check if it's a local variable
    if (localScope && localScope.has(assignName)) {
      // Local variable found
      this.usedSymbols.add(assignName);
    } else {
      // Check global scope
      const assignSymbol = this.symbolProvider.findDefinition(this.uri, assignName);
      
      // If not found and not in a class, report an error
      if (!assignSymbol && !this.currentClass) {
        this.addDiagnostic({
          message: `Cannot assign to undeclared variable '${assignName}'`,
          severity: DiagnosticSeverity.Error,
          range: this.tokenToRange(expression.name)
        });
      } else if (assignSymbol) {
        // Mark as used
        this.usedSymbols.add(assignName);
      }
    }
    
    // Analyze the assigned value
    this.analyzeExpression(expression.value, localScope);
  }
  
  /**
   * Analyze a binary expression
   */
  private analyzeBinaryExpression(expression: BinaryExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.left, localScope);
    this.analyzeExpression(expression.right, localScope);
    
    // Type checking for binary operations
    this.checkBinaryOperationTypes(expression);
  }
  
  /**
   * Analyze a unary expression
   */
  private analyzeUnaryExpression(expression: UnaryExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.right, localScope);
    
    // Type checking for unary operations
    this.checkUnaryOperationTypes(expression);
  }
  
  /**
   * Analyze a logical expression
   */
  private analyzeLogicalExpression(expression: LogicalExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.left, localScope);
    this.analyzeExpression(expression.right, localScope);
  }
  
  /**
   * Analyze a function call expression
   */
  private analyzeCallExpression(expression: CallExpression, localScope?: Map<string, Token>): void {
    // Analyze the callee
    this.analyzeExpression(expression.callee, localScope);
    
    // Check if it's a direct call to a known function
    if (expression.callee.type === 'variable') {
      const funcName = expression.callee.name.lexeme;
      const funcSymbol = this.symbolProvider.findDefinition(this.uri, funcName);
      
      if (funcSymbol) {
        // Mark as used
        this.usedSymbols.add(funcName);
        
        // Check argument count if it's a function
        if (funcSymbol.parameters) {
          const expectedParamCount = funcSymbol.parameters.length;
          const actualArgCount = expression.arguments.length;
          
          // Check if we have the right number of arguments
          // (allowing fewer if there are default parameters)
          const requiredParams = funcSymbol.parameters.filter(p => !p.defaultValue).length;
          
          if (actualArgCount < requiredParams || actualArgCount > expectedParamCount) {
            this.addDiagnostic({
              message: `Function '${funcName}' expects ${requiredParams}-${expectedParamCount} arguments, but got ${actualArgCount}`,
              severity: DiagnosticSeverity.Error,
              range: this.tokenToRange(expression.paren)
            });
          }
        }
      }
    }
    
    // Analyze all arguments
    for (const arg of expression.arguments) {
      this.analyzeExpression(arg, localScope);
    }
  }
  
  /**
   * Analyze a property access expression (obj.prop)
   */
  private analyzeGetExpression(expression: GetExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.object, localScope);
    
    // Try to check if the property exists on the object type
    this.checkPropertyAccess(expression);
  }
  
  /**
   * Analyze a property assignment expression (obj.prop = value)
   */
  private analyzeSetExpression(expression: SetExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.object, localScope);
    this.analyzeExpression(expression.value, localScope);
    
    // Check if property can be set
    this.checkPropertyAssignment(expression);
  }
  
  /**
   * Analyze an array/map index expression (arr[index])
   */
  private analyzeIndexExpression(expression: IndexExpression, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.object, localScope);
    this.analyzeExpression(expression.index, localScope);
    
    // Check if object is indexable
    this.checkIndexable(expression);
  }
  
  /**
   * Analyze an array/map index assignment expression (arr[index] = value)
   */
  private analyzeIndexSetExpression(expression: Expression & { 
    object: Expression; 
    index: Expression;
    value: Expression 
  }, localScope?: Map<string, Token>): void {
    this.analyzeExpression(expression.object, localScope);
    this.analyzeExpression(expression.index, localScope);
    this.analyzeExpression(expression.value, localScope);
    
    // Check if object is indexable
    this.checkIndexable(expression);
  }
  
  /**
   * Analyze a 'this' expression
   */
  private analyzeThisExpression(expression: ThisExpression): void {
    // Check if 'this' is used outside of a class method
    if (!this.currentClass) {
      this.addDiagnostic({
        message: `'this' can only be used in a class method`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(expression.keyword)
      });
    }
  }
  
  /**
   * Analyze a 'super' expression
   */
  private analyzeSuperExpression(expression: SuperExpression): void {
    // Check if 'super' is used outside of a class method
    if (!this.currentClass) {
      this.addDiagnostic({
        message: `'super' can only be used in a class method`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(expression.keyword)
      });
      return;
    }
    
    // Check if the class has a superclass
    if (!this.currentClass.superClass) {
      this.addDiagnostic({
        message: `'super' used in class with no superclass`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(expression.keyword)
      });
    }
    
    // Check if the superclass has the method being called
    // This would require resolving the superclass type
  }
  
  /**
   * Analyze a 'new' expression
   */
  private analyzeNewExpression(expression: NewExpression, localScope?: Map<string, Token>): void {
    // Check if the class name is a variable
    if (expression.className.type === 'variable') {
      const className = expression.className.name.lexeme;
      const classSymbol = this.symbolProvider.findDefinition(this.uri, className);
      
      if (!classSymbol) {
        this.addDiagnostic({
          message: `Cannot find class '${className}'`,
          severity: DiagnosticSeverity.Error,
          range: this.tokenToRange(expression.className.name)
        });
      } else if (classSymbol.kind !== SymbolKind.Class) {
        this.addDiagnostic({
          message: `'${className}' is not a class`,
          severity: DiagnosticSeverity.Error,
          range: this.tokenToRange(expression.className.name)
        });
      } else {
        // Mark class as used
        this.usedSymbols.add(className);
        
        // Check constructor arguments if we can determine them
        // This would require knowing the class's constructor signature
      }
    } else {
      // Analyze the class name expression
      this.analyzeExpression(expression.className, localScope);
    }
    
    // Analyze constructor arguments
    for (const arg of expression.arguments) {
      this.analyzeExpression(arg, localScope);
    }
  }
  
  /**
   * Check if a class has required methods based on its name
   * This can be customized for your language's conventions
   */
  private checkRequiredMethods(classDecl: ClassDeclaration): void {
    const className = classDecl.name.lexeme.toLowerCase();
    const methodNames = new Set(classDecl.methods.map(m => m.name.lexeme.toLowerCase()));
    
    // Example: If class is named "XxxIterable", it should have an "iterate" method
    if (className.endsWith('iterable') && !methodNames.has('iterate')) {
      this.addDiagnostic({
        message: `Class '${classDecl.name.lexeme}' should have an 'iterate' method`,
        severity: DiagnosticSeverity.Warning,
        range: this.tokenToRange(classDecl.name)
      });
    }
  }
  
  /**
   * Check that a superclass is valid
   */
  private checkValidSuperClass(classDecl: ClassDeclaration): void {
    if (!classDecl.superClass || classDecl.superClass.type !== 'variable') {
      return;
    }
    
    const superClassName = classDecl.superClass.name.lexeme;
    const superClassSymbol = this.symbolProvider.findDefinition(this.uri, superClassName);
    
    if (!superClassSymbol) {
      this.addDiagnostic({
        message: `Cannot find superclass '${superClassName}'`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(classDecl.superClass.name)
      });
    } else if (superClassSymbol.kind !== SymbolKind.Class) {
      this.addDiagnostic({
        message: `'${superClassName}' is not a class`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(classDecl.superClass.name)
      });
    } else if (superClassName === classDecl.name.lexeme) {
      this.addDiagnostic({
        message: `Class '${classDecl.name.lexeme}' cannot inherit from itself`,
        severity: DiagnosticSeverity.Error,
        range: this.tokenToRange(classDecl.superClass.name)
      });
    }
    
    // Mark superclass as used
    this.usedSymbols.add(superClassName);
  }
  
  /**
   * Check type compatibility between variable declaration and initializer
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkTypeCompatibility(varDecl: VarDeclaration, expr: Expression): void {
    // This would need type inference or explicit type annotations
  }
  
  /**
   * Check binary operation type compatibility
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkBinaryOperationTypes(expr: BinaryExpression): void {
    // This would need type inference
  }
  
  /**
   * Check unary operation type compatibility
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkUnaryOperationTypes(expr: UnaryExpression): void {
    // This would need type inference
  }
  
  /**
   * Check if an object has a property
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkPropertyAccess(expr: GetExpression): void {
    // This would need type inference
  }
  
  /**
   * Check if a property can be assigned
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkPropertyAssignment(expr: SetExpression): void {
    // This would need type inference
  }
  
  /**
   * Check if an object is indexable
   * This is a placeholder - in a real implementation you'd have type information
   */
  private checkIndexable(expr: Expression & { object: Expression }): void {
    // This would need type inference
  }
  
  /**
   * Find parameters used in a statement
   */
  private findUsedParameters(stmt: Statement, usedParams: Set<string>): void {
    if (!stmt || typeof stmt !== 'object' || !('type' in stmt)) {
      return;
    }
    
    switch (stmt.type) {
      case 'expressionStatement':
        this.findUsedParametersInExpr(stmt.expression, usedParams);
        break;
        
      case 'ifStatement':
        this.findUsedParametersInExpr(stmt.condition, usedParams);
        this.findUsedParameters(stmt.thenBranch, usedParams);
        if (stmt.elseBranch) {
          this.findUsedParameters(stmt.elseBranch, usedParams);
        }
        break;
        
      case 'whileStatement':
        this.findUsedParametersInExpr(stmt.condition, usedParams);
        this.findUsedParameters(stmt.body, usedParams);
        break;
        
      case 'forStatement':
        if (stmt.initializer && 'type' in stmt.initializer && 
            stmt.initializer.type !== 'varDeclaration') {
          this.findUsedParametersInExpr(stmt.initializer as Expression, usedParams);
        }
        if (stmt.condition) {
          this.findUsedParametersInExpr(stmt.condition, usedParams);
        }
        if (stmt.increment) {
          this.findUsedParametersInExpr(stmt.increment, usedParams);
        }
        this.findUsedParameters(stmt.body, usedParams);
        break;
        
      case 'forEachStatement':
        this.findUsedParametersInExpr(stmt.iterable, usedParams);
        this.findUsedParameters(stmt.body, usedParams);
        break;
        
      case 'returnStatement':
        if (stmt.value) {
          this.findUsedParametersInExpr(stmt.value, usedParams);
        }
        break;
        
      case 'block':
        for (const s of stmt.statements) {
          this.findUsedParameters(s, usedParams);
        }
        break;
        
      case 'switchStatement':
        this.findUsedParametersInExpr(stmt.condition, usedParams);
        for (const caseItem of stmt.cases) {
          if (caseItem.value) {
            this.findUsedParametersInExpr(caseItem.value, usedParams);
          }
          for (const caseStmt of caseItem.statements) {
            this.findUsedParameters(caseStmt, usedParams);
          }
        }
        break;
        
      case 'tryCatchStatement':
        this.findUsedParameters(stmt.tryBlock, usedParams);
        if (stmt.catchBlock) {
          this.findUsedParameters(stmt.catchBlock, usedParams);
        }
        if (stmt.finallyBlock) {
          this.findUsedParameters(stmt.finallyBlock, usedParams);
        }
        break;
    }
  }
  
  /**
   * Find parameters used in an expression
   */
  private findUsedParametersInExpr(expr: Expression, usedParams: Set<string>): void {
    if (!expr || typeof expr !== 'object' || !('type' in expr)) {
      return;
    }

    switch (expr.type) {
      case 'variable':
        usedParams.add(expr.name.lexeme);
        this.usedSymbols.add(expr.name.lexeme);
        break;
        
      case 'binary':
        this.findUsedParametersInExpr(expr.left, usedParams);
        this.findUsedParametersInExpr(expr.right, usedParams);
        break;
        
      case 'logical':
        this.findUsedParametersInExpr(expr.left, usedParams);
        this.findUsedParametersInExpr(expr.right, usedParams);
        break;
        
      case 'unary':
        this.findUsedParametersInExpr(expr.right, usedParams);
        break;
        
      case 'call':
        this.findUsedParametersInExpr(expr.callee, usedParams);
        for (const arg of expr.arguments) {
          this.findUsedParametersInExpr(arg, usedParams);
        }
        break;
        
      case 'get':
        this.findUsedParametersInExpr(expr.object, usedParams);
        break;
        
      case 'set':
        this.findUsedParametersInExpr(expr.object, usedParams);
        this.findUsedParametersInExpr(expr.value, usedParams);
        break;
        
      case 'index':
        this.findUsedParametersInExpr(expr.object, usedParams);
        this.findUsedParametersInExpr(expr.index, usedParams);
        break;
        
      case 'indexSet':
        this.findUsedParametersInExpr(expr.object, usedParams);
        this.findUsedParametersInExpr(expr.index, usedParams);
        this.findUsedParametersInExpr(expr.value, usedParams);
        break;
        
      case 'grouping':
        this.findUsedParametersInExpr(expr.expression, usedParams);
        break;
        
      case 'assign':
        this.usedSymbols.add(expr.name.lexeme); // Variable being assigned to is used
        this.findUsedParametersInExpr(expr.value, usedParams);
        break;
        
      case 'array':
        if (expr.elements && Array.isArray(expr.elements)) {
          for (const element of expr.elements) {
            this.findUsedParametersInExpr(element, usedParams);
          }
        }
        break;
        
      case 'map':
        if (expr.keys && Array.isArray(expr.keys)) {
          for (const key of expr.keys) {
            this.findUsedParametersInExpr(key, usedParams);
          }
        }
        if (expr.values && Array.isArray(expr.values)) {
          for (const value of expr.values) {
            this.findUsedParametersInExpr(value, usedParams);
          }
        }
        break;
        
      case 'new':
        if (expr.className.type === 'variable') {
          this.usedSymbols.add(expr.className.name.lexeme);
        } else {
          this.findUsedParametersInExpr(expr.className, usedParams);
        }
        
        for (const arg of expr.arguments) {
          this.findUsedParametersInExpr(arg, usedParams);
        }
        break;
    }
  }
  
  /**
   * Check for unused symbols
   */
  private checkUnusedSymbols(): void {
    // Skip checking if there were errors
    const hasErrors = this.diagnostics.some(d => d.severity === DiagnosticSeverity.Error);
    if (hasErrors) return;
    
    for (const [symbol, token] of this.definedSymbols.entries()) {
      if (!this.usedSymbols.has(symbol) && !this.isSpecialSymbol(symbol)) {
        this.addDiagnostic({
          message: `'${symbol}' is declared but never used`,
          severity: DiagnosticSeverity.Warning,
          range: this.tokenToRange(token)
        });
      }
    }
  }
  
  /**
   * Check if all functions have return statements
   */
  private checkFunctionReturns(): void {
    // Skip checking if there were errors
    const hasErrors = this.diagnostics.some(d => d.severity === DiagnosticSeverity.Error);
    if (hasErrors) return;
    
    for (const [funcName, hasReturn] of this.functionReturnPaths.entries()) {
      // Skip main function, constructors, and functions that return
      if (funcName === 'main' || funcName === 'constructor' || hasReturn) {
        continue;
      }
      
      // Find the function token
      const funcToken = this.definedSymbols.get(funcName);
      if (funcToken) {
        this.addDiagnostic({
          message: `Function '${funcName}' has no return statement`,
          severity: DiagnosticSeverity.Warning,
          range: this.tokenToRange(funcToken)
        });
      }
    }
  }
  
  /**
   * Check if a symbol is a redefinition in the current scope
   */
  private isLocalRedefinition(name: string): boolean {
    // Skip global symbols in different files
    const symbol = this.symbolProvider.findDefinition(this.uri, name);
    
    // Check if it's already defined in our current file
    return Boolean(symbol && this.definedSymbols.has(name));
  }
  
  /**
   * Check if a symbol is special (should be excluded from unused warnings)
   */
  private isSpecialSymbol(name: string): boolean {
    // Special symbols like main function, constructor, etc.
    return name === 'main' || name === 'constructor' || name.startsWith('_');
  }
  
  /**
   * Convert a token to a diagnostic range
   */
  private tokenToRange(token: Token) {
    return {
      start: { 
        line: token.line - 1, 
        character: token.column || 0 
      },
      end: { 
        line: token.line - 1, 
        character: (token.column || 0) + token.lexeme.length 
      }
    };
  }
  
  /**
   * Get a range for a statement (best effort)
   */
  private getStatementRange(stmt: Statement): {
    start: { line: number; character: number; };
    end: { line: number; character: number; };
  } {
    // Try to find a token in the statement to use for position
    if (stmt.type === 'expressionStatement' && 
        stmt.expression.type === 'variable') {
      return this.tokenToRange(stmt.expression.name);
    }
    
    if (stmt.type === 'returnStatement') {
      return this.tokenToRange(stmt.keyword);
    }
    
    if (stmt.type === 'ifStatement') {
      // Use condition if it has a variable
      if (stmt.condition.type === 'variable') {
        return this.tokenToRange(stmt.condition.name);
      }
    }
    
    // Default position
    return {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 1 }
    };
  }
  
  /**
   * Add a diagnostic with ChaiScript source tag
   */
  private addDiagnostic(diagnostic: Diagnostic): void {
    diagnostic.source = 'ChaiScript';
    this.diagnostics.push(diagnostic);
  }
}