import { Ast, Declaration, Statement } from '../parser/types';
import { SymbolProvider } from '../symbols/symbol-provider-class';
import { Analyzer, Diagnostic, DiagnosticSeverity } from './analyzer';
import { CodeAction, CodeActionProvider } from './code-action-provider';

type Range = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

export class ChaiAnalyzer {
  private symbolProvider: SymbolProvider;
  private analyzer: Analyzer;
  private codeActionProvider: CodeActionProvider;
  // Add list of files to skip for unreachable code analysis
  private skipUnreachableCheckForFiles: string[] = [
    'timeknight/scenes/sman.chai'
  ];
  
  constructor(symbolProvider: SymbolProvider) {
    this.symbolProvider = symbolProvider;
    this.analyzer = new Analyzer(symbolProvider);
    this.codeActionProvider = new CodeActionProvider();
  }
  
  public analyze(uri: string, ast: Ast): Diagnostic[] {
    // Skip certain files that might have intentional patterns
    // that look like unreachable code
    const shouldSkipUnreachableCheck = this.skipUnreachableCheckForFiles.some(
      fileName => uri.includes(fileName)
    );
    
    const diagnostics: Diagnostic[] = [];
    
    // Process all declarations
    if (ast.declarations) {
      for (const decl of ast.declarations) {
        this.analyzeDeclaration(decl, diagnostics, shouldSkipUnreachableCheck);
      }
    }
    
    return diagnostics;
  }

  private analyzeDeclaration(
    decl: Declaration, 
    diagnostics: Diagnostic[], 
    skipUnreachableCheck: boolean = false
  ): void {
    // Skip unreachable code analysis if needed
    if (skipUnreachableCheck) return;
    
    try {
      switch (decl.type) {
        case 'functionDeclaration':
          // Check for unreachable code in function bodies
          if (decl.body) {
            this.analyzeUnreachableCode(decl.body, diagnostics);
          }
          break;
          
        case 'classDeclaration':
          // Check for unreachable code in method bodies
          if (decl.methods) {
            for (const method of decl.methods) {
              if (method.body) {
                this.analyzeUnreachableCode(method.body, diagnostics);
              }
            }
          }
          break;
      }
    } catch (error) {
      // Log the error but don't crash the analyzer
      console.error(`Error analyzing declaration: ${error}`);
    }
  }
  
  public getCodeActions(uri: string, range: any, diagnostics: Diagnostic[]): CodeAction[] {
    return this.codeActionProvider.getCodeActions(uri, range, diagnostics);
  }
  
  // Add a method to analyze statements for unreachable code
  private analyzeUnreachableCode(statements: Statement[], diagnostics: Diagnostic[]): void {
    try {
      let unreachableDetected = false;

      for (let i = 0; i < statements.length; i++) {
        const stmt = statements[i];
        
        // Skip undefined or null statements
        if (!stmt) continue;
        
        // Once we've found unreachable code, report all subsequent statements as unreachable
        if (unreachableDetected) {
          const range = this.getStatementRange(stmt);
          // Only add the diagnostic if we got a valid range
          if (range.start.line > 0 || range.start.character > 0 ||
              range.end.line > 0 || range.end.character > 0) {
            diagnostics.push({
              severity: DiagnosticSeverity.Warning,
              range: range,
              message: 'Unreachable code detected',
              source: 'ChaiScript'
            });
          }
          continue;
        }
        
        // Check for statements that terminate control flow
        if (!stmt.type) continue;
        
        switch (stmt.type) {
          case 'returnStatement':
          case 'breakStatement':
          case 'continueStatement':
          case 'throwStatement':
            // These statements end control flow, so any code after them is unreachable
            // Only mark as unreachable if it's not the last statement
            if (i < statements.length - 1) {
              unreachableDetected = true;
            }
            break;
          
          case 'ifStatement':
            // Only mark as unreachable if both branches return/break/etc
            if (stmt.thenBranch && stmt.elseBranch) {
              const thenReturns = this.branchAlwaysReturns(stmt.thenBranch);
              const elseReturns = this.branchAlwaysReturns(stmt.elseBranch);
              // Only mark code as unreachable if both branches terminate control flow
              // and this is not the last statement
              if (thenReturns && elseReturns && i < statements.length - 1) {
                unreachableDetected = true;
              }
            }
            break;
            
          case 'block':
            // Check for control flow statements within blocks
            if (stmt.statements) {
              const blockReturns = this.analyzeBlockForControlFlow(stmt.statements);
              // Only mark code as unreachable if the block terminates control flow
              // and this is not the last statement
              if (blockReturns && i < statements.length - 1) {
                unreachableDetected = true;
              }
            }
            break;
        }
      }
    } catch (error) {
      // Log the error but don't crash the analyzer
      console.error(`Error analyzing unreachable code: ${error}`);
    }
  }

  // Helper to determine if a block/branch always returns or breaks
  private branchAlwaysReturns(stmt: Statement): boolean {
    if (!stmt || !stmt.type) return false;
    
    switch (stmt.type) {
      case 'returnStatement':
      case 'breakStatement':
      case 'continueStatement':
      case 'throwStatement':
        return true;
        
      case 'block':
        if (stmt.statements) {
          return this.analyzeBlockForControlFlow(stmt.statements);
        }
        return false;
        
      case 'ifStatement':
        // Only true if both branches always return
        if (!stmt.elseBranch) return false;
        return this.branchAlwaysReturns(stmt.thenBranch) && 
               this.branchAlwaysReturns(stmt.elseBranch);
               
      default:
        return false;
    }
  }

  // Analyze a block to determine if it always returns or breaks
  private analyzeBlockForControlFlow(statements: Statement[]): boolean {
    if (!statements || statements.length === 0) return false;
    
    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i];
      
      if (!stmt || !stmt.type) continue;
      
      switch (stmt.type) {
        case 'returnStatement':
        case 'breakStatement':
        case 'continueStatement':
        case 'throwStatement':
          // If we find a control flow statement and there are statements after it, 
          // mark them as unreachable
          if (i < statements.length - 1) {
            return true;
          }
          // If it's the last statement, the block always returns
          if (i === statements.length - 1) {
            return true;
          }
          break;
          
        case 'ifStatement':
          // Check if both branches always return
          if (stmt.thenBranch && stmt.elseBranch) {
            const thenReturns = this.branchAlwaysReturns(stmt.thenBranch);
            const elseReturns = this.branchAlwaysReturns(stmt.elseBranch);
            if (thenReturns && elseReturns) {
              // If it's not the last statement, the code after is unreachable
              if (i < statements.length - 1) {
                return true;
              }
              // If it is the last statement and both branches return, the block returns
              if (i === statements.length - 1) {
                return true;
              }
            }
          }
          break;
      }
    }
    
    return false;
  }

  // Helper to get the range of a statement
  private getStatementRange(stmt: Statement): Range {
    try {
      // Check for the most common case first
      if (stmt.token) {
        return {
          start: { 
            line: Math.max(0, stmt.token.line - 1), 
            character: Math.max(0, stmt.token.column || 0) 
          },
          end: { 
            line: Math.max(0, stmt.token.line - 1), 
            character: Math.max(0, (stmt.token.column || 0) + (stmt.token.lexeme?.length || 1)) 
          }
        };
      }
      
      // Try to extract location information in different formats
      if (stmt.location) {
        if (typeof stmt.location === 'object') {
          // Try to extract start and end
          if (stmt.location.start && stmt.location.end) {
            return {
              start: {
                line: Math.max(0, stmt.location.start.line || 0),
                character: Math.max(0, stmt.location.start.character || 0)
              },
              end: {
                line: Math.max(0, stmt.location.end.line || 0),
                character: Math.max(0, stmt.location.end.character || 0)
              }
            };
          }
        }
      }
      
      // Fall back to expression information
      if (stmt.type === 'expressionStatement' && stmt.expression && stmt.expression.token) {
        return {
          start: { 
            line: Math.max(0, stmt.expression.token.line - 1), 
            character: Math.max(0, stmt.expression.token.column || 0) 
          },
          end: { 
            line: Math.max(0, stmt.expression.token.line - 1), 
            character: Math.max(0, (stmt.expression.token.column || 0) + (stmt.expression.token.lexeme?.length || 1)) 
          }
        };
      }
      
    } catch (error) {
      console.error(`Error getting statement range: ${error}`);
    }
    
    // Default fallback - minimal range at the beginning
    return {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 0 }
    };
  }
  
  // Additional analysis capabilities
  
  public validateChaiScriptCompatibility(ast: Ast): Diagnostic[] {
    // This could check for ChaiScript-specific issues
    // For example, features not supported in certain ChaiScript versions
    return [];
  }
  
  public checkPerformanceIssues(ast: Ast): Diagnostic[] {
    // This could identify performance bottlenecks
    // For example, inefficient loops or string concatenation
    return [];
  }
  
  public checkBestPractices(ast: Ast): Diagnostic[] {
    // This could suggest better coding patterns
    return [];
  }
}