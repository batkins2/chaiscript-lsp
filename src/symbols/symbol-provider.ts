// Ensure the Lexer module exists at the specified path, or update the path if necessary.
// Example: If the correct path is '../parser/lexer', update as follows:
import { Lexer } from '../parser/lexer';
import { Parser } from '../parser/parser';
import { Ast } from '../parser/types'; // Ensure Ast is imported from types
import { SymbolProvider } from './symbol-provider-class'; // Update the path as needed

const symbolProvider = new SymbolProvider();
function parse(uri: string, source: string): Ast {
  const lexer = new Lexer(source);
  const tokens = lexer.scanTokens();
  const parser = new Parser(tokens);
  const ast = parser.parse() as Ast;
  
  // Collect symbols from the AST
  symbolProvider.collectSymbols(uri, ast);
  
  return ast;
}

// Example usage
const sourceCode = `
  function factorial(n) {
    if (n <= 1) {
      return 1;
    }
    return n * factorial(n - 1);
  }
  
  var result = factorial(5);
`;

try {
  const uri = "file:///example.chai";
  const ast = parse(uri, sourceCode);
  console.log("AST:", JSON.stringify(ast, null, 2));
  
  // Get document symbols
  const symbols = symbolProvider.getDocumentSymbols(uri);
  console.log("Symbols:", JSON.stringify(symbols, null, 2));
  
  // Example: find definition of 'factorial'
  const factorialDef = symbolProvider.findDefinition(uri, "factorial");
  console.log("Factorial definition:", factorialDef);
  
  // Example: get completions at a position
  const completions = symbolProvider.getCompletions(uri, 3, 10); // Inside factorial function
  console.log("Completions at position (3,10):", completions.map(s => s.name));
  
} catch (error) {
  console.error("Error parsing code:", error);
}