import { Lexer } from './parser/lexer';
import { Parser } from './parser/parser';
import { SymbolProvider } from './symbols/symbol-provider-class';
import { ChaiAnalyzer } from './analyzer/chai-analyzer';
import { Ast } from './parser/types';

const symbolProvider = new SymbolProvider();
const chaiAnalyzer = new ChaiAnalyzer(symbolProvider);
function parse(uri: string, source: string) {
  const lexer = new Lexer(source);
  const tokens = lexer.scanTokens();
  const parser = new Parser(tokens);
  let ast = parser.parse() as Ast;

  // Ensure error AST includes 'declarations' property for type compatibility
  if (ast.type === "error" && !("declarations" in ast)) {
    ast = Object.assign({}, ast, { declarations: [] });
  }
  
  // Collect symbols from the AST
  symbolProvider.collectSymbols(uri, ast);
  
  // Run analysis to get diagnostics
  const diagnostics = chaiAnalyzer.analyze(uri, ast);
  
  return { ast, diagnostics };
}

// Example usage
const sourceCode = `
  function factorial(n) {
    if (n <= 1) {
      return 1;
    }
    return n * factorial(n - 1);
  }
  
  // Missing initializer
  var result;
  
  // Unused variable
  var unused = 10;
  
  // Function with no return
  function noReturn() {
    var x = 1;
  }
  
  // Calling with wrong number of arguments
  factorial();
`;

try {
  const uri = "file:///example.chai";
  const { ast, diagnostics } = parse(uri, sourceCode);
  console.log("AST:", JSON.stringify(ast, null, 2).substring(0, 100) + "...");
  
  // Display diagnostics
  console.log("\nDiagnostics:");
  for (const diagnostic of diagnostics) {
    console.log(`[${diagnostic.severity === 1 ? 'ERROR' : 'WARNING'}] Line ${diagnostic.range.start.line + 1}: ${diagnostic.message}`);
  }
  
  // Get code actions for a specific diagnostic
  if (diagnostics.length > 0) {
    const firstDiagnostic = diagnostics[0];
    const codeActions = chaiAnalyzer.getCodeActions(uri, firstDiagnostic.range, [firstDiagnostic]);
    
    console.log("\nSuggested fixes for first diagnostic:");
    for (const action of codeActions) {
      console.log(`- ${action.title}`);
    }
  }
  
} catch (error) {
  console.error("Error parsing code:", error);
}