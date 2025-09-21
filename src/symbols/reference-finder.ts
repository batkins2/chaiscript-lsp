import { Declaration, Statement, Expression, Token } from '../parser/types';
import { SymbolKind } from './symbol';

/**
 * Finds references to a symbol in an AST
 */
export class ReferencesFinder {
  private name: string;
  private kind: SymbolKind;
  private references: { start: { line: number; character: number }; end: { line: number; character: number } }[] = [];
  
  constructor(name: string, kind: SymbolKind) {
    this.name = name;
    this.kind = kind;
  }
  
  /**
   * Visit a node in the AST
   */
  public visit(node: Declaration | Statement | Expression): void {
    if (!node) return;
    
    if ('type' in node) {
      switch (node.type) {
        case "variable":
          this.checkVariable(node);
          break;
          
        case "call":
          this.checkCall(node);
          break;
          
        case "get":
          this.checkProperty(node);
          break;
          
        case "set":
          this.checkPropertyAssignment(node);
          break;
          
        case "expressionStatement":
          if (node.expression) {
            this.visit(node.expression);
          }
          break;
          
        case "functionDeclaration":
          // Skip the name (it's a definition, not a reference)
          if (node.body) {
            for (const stmt of node.body) {
              this.visit(stmt);
            }
          }
          break;
          
        case "varDeclaration":
          // Skip the name (it's a definition, not a reference)
          if (node.initializer) {
            this.visit(node.initializer);
          }
          break;
          
        case "classDeclaration":
          // Skip the name (it's a definition, not a reference)
          if (node.methods) {
            for (const method of node.methods) {
              this.visit(method);
            }
          }
          break;
          
        case "block":
          if (node.statements) {
            for (const stmt of node.statements) {
              this.visit(stmt);
            }
          }
          break;
          
        // Add more cases for other node types
        case "ifStatement":
          this.visit(node.condition);
          this.visit(node.thenBranch);
          if (node.elseBranch) {
            this.visit(node.elseBranch);
          }
          break;
          
        case "whileStatement":
          this.visit(node.condition);
          this.visit(node.body);
          break;
          
        case "forStatement":
          if (node.initializer) {
            this.visit(node.initializer);
          }
          if (node.condition) {
            this.visit(node.condition);
          }
          if (node.increment) {
            this.visit(node.increment);
          }
          this.visit(node.body);
          break;
          
        case "returnStatement":
          if (node.value) {
            this.visit(node.value);
          }
          break;
          
        case "binary":
          this.visit(node.left);
          this.visit(node.right);
          break;
          
        case "logical":
          this.visit(node.left);
          this.visit(node.right);
          break;
          
        case "unary":
          this.visit(node.right);
          break;
      }
    }
  }
  
  /**
   * Check if a variable reference matches our target
   */
  private checkVariable(node: { name: Token }): void {
    if (node.name.lexeme === this.name && 
        (this.kind === SymbolKind.Variable || this.kind === SymbolKind.Parameter)) {
      this.addReference(node.name);
    }
  }
  
  /**
   * Check if a function call matches our target
   */
  private checkCall(node: { callee: any; arguments?: Expression[] }): void {
    if (node.callee && node.callee.type === "variable" && 
        node.callee.name.lexeme === this.name && 
        this.kind === SymbolKind.Function) {
      this.addReference(node.callee.name);
    } else {
      // Could be a method call like obj.method()
      this.visit(node.callee);
    }
    
    // Check arguments too
    if (node.arguments && Array.isArray(node.arguments)) {
      for (const arg of node.arguments) {
        this.visit(arg);
      }
    }
  }
  
  /**
   * Check if a property access matches our target
   */
  private checkProperty(node: { name: Token }): void {
    if (node.name.lexeme === this.name && 
        (this.kind === SymbolKind.Property || this.kind === SymbolKind.Method)) {
      this.addReference(node.name);
    }
  }
  
  /**
   * Check if a property assignment matches our target
   */
  private checkPropertyAssignment(node: { name: Token, value: Expression }): void {
    if (node.name.lexeme === this.name && 
        this.kind === SymbolKind.Property) {
      this.addReference(node.name);
    }
    
    // Check the value too
    if (node.value) {
      this.visit(node.value);
    }
  }
  
  /**
   * Add a reference to the list
   */
  private addReference(token: Token): void {
    this.references.push({
      start: { line: token.line - 1, character: token.column || 0 },
      end: { line: token.line - 1, character: (token.column || 0) + token.lexeme.length }
    });
  }
  
  /**
   * Get all found references
   */
  public getReferences(): { start: { line: number; character: number }; end: { line: number; character: number } }[] {
    return this.references;
  }
}