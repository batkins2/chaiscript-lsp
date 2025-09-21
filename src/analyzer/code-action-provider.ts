import { Diagnostic, DiagnosticSeverity } from './analyzer';

export interface TextEdit {
  range: {
    start: { line: number; character: number; };
    end: { line: number; character: number; };
  };
  newText: string;
}

export interface CodeAction {
  title: string;
  kind: string;
  diagnostics: Diagnostic[];
  edit: {
    changes: {
      [uri: string]: TextEdit[];
    };
  };
}

export class CodeActionProvider {
  public getCodeActions(uri: string, range: any, diagnostics: Diagnostic[]): CodeAction[] {
    const actions: CodeAction[] = [];
    
    for (const diagnostic of diagnostics) {
      // Generate quick fixes based on diagnostic type
      const quickFixes = this.getQuickFixesForDiagnostic(uri, diagnostic);
      actions.push(...quickFixes);
    }
    
    return actions;
  }
  
  private getQuickFixesForDiagnostic(uri: string, diagnostic: Diagnostic): CodeAction[] {
    const actions: CodeAction[] = [];
    
    // Add initialization for variables with no initializer
    if (diagnostic.message.includes('has no initializer')) {
      const match = diagnostic.message.match(/Variable '([^']+)'/);
      if (match) {
        const variableName = match[1];
        
        actions.push({
          title: `Initialize '${variableName}' with null`,
          kind: 'quickfix',
          diagnostics: [diagnostic],
          edit: {
            changes: {
              [uri]: [
                {
                  range: diagnostic.range,
                  newText: `${variableName} = null`
                }
              ]
            }
          }
        });
        
        actions.push({
          title: `Initialize '${variableName}' with empty string`,
          kind: 'quickfix',
          diagnostics: [diagnostic],
          edit: {
            changes: {
              [uri]: [
                {
                  range: diagnostic.range,
                  newText: `${variableName} = ""`
                }
              ]
            }
          }
        });
      }
    }
    
    // Add return statement to functions without returns
    else if (diagnostic.message.includes('has no return statement')) {
      const match = diagnostic.message.match(/Function '([^']+)'/);
      if (match) {
        actions.push({
          title: 'Add return null statement',
          kind: 'quickfix',
          diagnostics: [diagnostic],
          edit: {
            changes: {
              [uri]: [
                {
                  range: {
                    start: { line: diagnostic.range.end.line + 1, character: 0 },
                    end: { line: diagnostic.range.end.line + 1, character: 0 }
                  },
                  newText: '  return null;\n'
                }
              ]
            }
          }
        });
      }
    }
    
    // Remove unused variables
    else if (diagnostic.message.includes('is declared but never used')) {
      const match = diagnostic.message.match(/'([^']+)'/);
      if (match) {
        actions.push({
          title: `Remove unused declaration`,
          kind: 'quickfix',
          diagnostics: [diagnostic],
          edit: {
            changes: {
              [uri]: [
                {
                  range: {
                    start: { line: diagnostic.range.start.line, character: 0 },
                    end: { line: diagnostic.range.end.line + 1, character: 0 }
                  },
                  newText: ''
                }
              ]
            }
          }
        });
      }
    }
    
    return actions;
  }
}