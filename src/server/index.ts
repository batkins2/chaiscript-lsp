import {
  createConnection,
  TextDocuments,
  Diagnostic,
  DiagnosticSeverity,
  ProposedFeatures,
  InitializeParams,
  TextDocumentSyncKind,
  InitializeResult,
  CompletionItem,
  TextDocumentPositionParams,
  CompletionItemKind,
  Definition,
  Location,
  CodeAction,
  CodeActionParams,
  TextDocumentChangeEvent,
  DocumentSymbolParams,
  SymbolInformation,
  WorkspaceSymbolParams,
  Hover,
  MarkupContent,
  MarkupKind,
  CodeActionKind,
  SymbolKind as VSCodeSymbolKind,
  DocumentSymbol,
  SemanticTokens,
  SemanticTokensBuilder,
  SemanticTokensLegend,
  ExecuteCommandParams
} from 'vscode-languageserver/node';

import {
  TextDocument,
  Range,
  Position
} from 'vscode-languageserver-textdocument';

import { Lexer } from '../parser/lexer';
import { Parser } from '../parser/parser';
import type { Ast, Declaration, Expression, StatementOrDeclaration } from '../parser/types';
import { SymbolProvider } from '../symbols/symbol-provider-class';
import { ChaiAnalyzer } from '../analyzer/chai-analyzer';
import { Symbol as ChaiSymbol, SymbolKind as ChaiSymbolKind } from '../symbols/symbol';

// Add this import at the top of the file
import { URI } from 'vscode-uri';
import * as fs from 'fs';
import * as path from 'path';

// Add this function near the top of your file, after imports:

function normalizeUri(uriOrPath: string): string {
  // If it's a Windows path like "C:\Users\..."
  if (/^[a-zA-Z]:[\\/]/.test(uriOrPath)) {
    // Use vscode-uri to convert properly
    return URI.file(uriOrPath).toString();
  }
  
  // If it's already a URI, just ensure it's properly formatted
  if (uriOrPath.startsWith('file:///')) {
    // Make sure we use literal colon, not %3A
    return uriOrPath.replace('%3A', ':');
  }
  
  // For any other case, try to parse and normalize
  try {
    return URI.parse(uriOrPath).toString().replace('%3A', ':');
  } catch (e) {
    return uriOrPath;
  }
}


function getDocumentText(uri: string): string | null {
  // Normalize the URI first
  const normalizedUri = normalizeUri(uri);
  
  // First try to get the document from the documents manager
  const document = documents.get(normalizedUri);
  if (document) {
    return document.getText();
  }
  
  // If not found in open documents, try to read from disk
  try {
    const fsPath = URI.parse(normalizedUri).fsPath;
    if (fs.existsSync(fsPath)) {
      return fs.readFileSync(fsPath, 'utf8');
    }
  } catch (error) {
    console.error(`Error reading file ${normalizedUri}: ${error}`);
  }
  
  return null;
}

// Define token types and modifiers
const tokenTypes = [
  'namespace', 'type', 'class', 'enum', 'interface',
  'struct', 'typeParameter', 'parameter', 'variable', 'property',
  'enumMember', 'event', 'function', 'method', 'macro',
  'keyword', 'modifier', 'comment', 'string', 'number',
  'regexp', 'operator'
];
const tokenModifiers = [
  'declaration', 'definition', 'readonly', 'static',
  'deprecated', 'abstract', 'async', 'modification',
  'documentation', 'defaultLibrary'
];

// Create a map for faster lookups
const tokenTypesMap = Object.fromEntries(
  tokenTypes.map((tokenType, index) => [tokenType, index])
);
const tokenModifiersMap = Object.fromEntries(
  tokenModifiers.map((tokenModifier, index) => [tokenModifier, index])
);

// Create a text document manager
const documents: TextDocuments<TextDocument> = new TextDocuments(TextDocument);

// Create a connection for the server
const connection = createConnection(ProposedFeatures.all);

// Create instances of our symbol provider and analyzer
const symbolProvider = new SymbolProvider();
const chaiAnalyzer = new ChaiAnalyzer(symbolProvider);

// Store parsed ASTs for documents
const documentASTs = new Map<string, any>();

// Helper functions
function generateHoverContent(symbol: ChaiSymbol): string {
  let content = `### ${symbol.name}\n\n`;
  
  if (symbol.kind === ChaiSymbolKind.Function) {
    content += '```typescript\n';
    content += `function ${symbol.name}(`;
    
    if (symbol.children && symbol.children.length > 0) {
      content += symbol.children
        .filter(child => child.kind === ChaiSymbolKind.Variable)
        .map(param => param.name)
        .join(', ');
    }
    
    content += ')\n```\n';
  } else if (symbol.kind === ChaiSymbolKind.Variable) {
    content += '```typescript\n';
    content += `var ${symbol.name}: ${symbol.type || 'any'}`;
    content += '\n```\n';
  }
  
  if (symbol.documentation) {
    content += `\n${symbol.documentation}\n`;
  }
  
  return content;
}

// Removed duplicate getWordRangeAtPosition implementation

function convertSymbolKindToCompletionItemKind(kind: ChaiSymbolKind): CompletionItemKind {
  switch (kind) {
    case ChaiSymbolKind.Function: return CompletionItemKind.Function;
    case ChaiSymbolKind.Variable: return CompletionItemKind.Variable;
    case ChaiSymbolKind.Class: return CompletionItemKind.Class;
    case ChaiSymbolKind.Method: return CompletionItemKind.Method;
    case ChaiSymbolKind.Property: return CompletionItemKind.Property;
    case ChaiSymbolKind.Module: return CompletionItemKind.Module;
    case ChaiSymbolKind.Interface: return CompletionItemKind.Interface;
    default: return CompletionItemKind.Text;
  }
}

function convertSymbolKindToVSCodeSymbolKind(kind: ChaiSymbolKind): VSCodeSymbolKind {
  switch (kind) {
    case ChaiSymbolKind.Function: return VSCodeSymbolKind.Function;
    case ChaiSymbolKind.Variable: return VSCodeSymbolKind.Variable;
    case ChaiSymbolKind.Class: return VSCodeSymbolKind.Class;
    case ChaiSymbolKind.Method: return VSCodeSymbolKind.Method;
    case ChaiSymbolKind.Property: return VSCodeSymbolKind.Property;
    case ChaiSymbolKind.Module: return VSCodeSymbolKind.Module;
    case ChaiSymbolKind.Interface: return VSCodeSymbolKind.Interface;
    default: return VSCodeSymbolKind.String;
  }
}

// Function to get semantic tokens for a document
async function getSemanticTokens(uri: string, document: TextDocument): Promise<SemanticTokens> {
  const builder = new SemanticTokensBuilder();
  
  const ast = documentASTs.get(uri);
  if (!ast) {
    return builder.build();
  }
  
  // Process AST to extract tokens
  processAstForTokens(ast, builder, document);
  
  return builder.build();
}

// Process the AST to extract semantic tokens
function processAstForTokens(ast: any, builder: SemanticTokensBuilder, document: TextDocument): void {
  if (ast.type === "program" && ast.declarations) {
    for (const decl of ast.declarations) {
      processNode(decl, builder, document);
    }
  } else if (ast.type === "error" && ast.declarations) {
    // Handle partial AST
    for (const decl of ast.declarations) {
      try {
        processNode(decl, builder, document);
      } catch (e) {
        // Ignore errors in token processing for partial AST
      }
    }
  }
}

// Process a single AST node for tokens
function processNode(node: any, builder: SemanticTokensBuilder, document: TextDocument): void {
  if (!node || typeof node !== 'object') return;
  
  switch (node.type) {
    case "classDeclaration":
      if (node.name) {
        const line = node.name.line - 1; // Convert to 0-based
        const startChar = getTokenStartPosition(document, line, node.name.lexeme);
        
        if (startChar !== -1) {
          builder.push(
            line,
            startChar,
            node.name.lexeme.length,
            tokenTypesMap.class,
            tokenModifiersMap.declaration
          );
        }
      }
      
      // Process methods in the class
      if (node.methods && Array.isArray(node.methods)) {
        for (const method of node.methods) {
          if (method) {
            // Add a flag to indicate this is a method
            method.isMethod = true;
            processNode(method, builder, document);
          }
        }
      }
      break;
      
    case "functionDeclaration":
      if (node.name) {
        const line = node.name.line - 1;
        const startChar = getTokenStartPosition(document, line, node.name.lexeme);
        
        if (startChar !== -1) {
          // Use method type if this is a method in a class
          const tokenType = node.isMethod ? tokenTypesMap.method : tokenTypesMap.function;
          
          builder.push(
            line,
            startChar,
            node.name.lexeme.length,
            tokenType,
            tokenModifiersMap.declaration
          );
        }
      }
      
      // Process parameters
      if (node.params && Array.isArray(node.params)) {
        for (const param of node.params) {
          if (param && param.name) {
            const paramLine = param.name.line - 1;
            const paramChar = getTokenStartPosition(document, paramLine, param.name.lexeme);
            
            if (paramChar !== -1) {
              builder.push(
                paramLine,
                paramChar,
                param.name.lexeme.length,
                tokenTypesMap.parameter,
                0
              );
            }
          }
        }
      }
      break;
  }
}

// Helper to get the start position of a token in a line
function getTokenStartPosition(document: TextDocument, line: number, text: string): number {
  const lineText = document.getText({
    start: { line, character: 0 },
    end: { line, character: Number.MAX_SAFE_INTEGER }
  });
  
  // Use regular expression to find exact match with word boundaries
  const regex = new RegExp(`\\b${escapeRegExp(text)}\\b`);
  const match = regex.exec(lineText);
  
  return match ? match.index : -1;
}

// Helper function to escape special regex characters
function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Helper function to find a token in the text
function findTokenInText(text: string, token: string): { line: number, character: number } | null {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const charIndex = lines[i].indexOf(token);
    if (charIndex !== -1) {
      return { line: i, character: charIndex };
    }
  }
  return null;
}

function convertToDiagnostic(diagnostic: any): Diagnostic {
  return {
    severity: diagnostic.severity,
    range: diagnostic.range,
    message: diagnostic.message,
    source: diagnostic.source || 'ChaiScript'
  };
}

// The content of a text document has changed
documents.onDidChangeContent((change: TextDocumentChangeEvent<TextDocument>) => {
  validateTextDocument(change.document);
});

// Validate a text document
async function validateTextDocument(textDocument: TextDocument): Promise<void> {
  try {
    connection.console.log(`Validating document: ${textDocument.uri}`);
    
    const text = textDocument.getText();
    const uri = textDocument.uri;
    
    try {
      // Parse the document
      const lexer = new Lexer(text);
      const tokens = lexer.scanTokens();
      
      // Add extra logging to help diagnose issues
      connection.console.log(`Found ${tokens.length} tokens`);
      
      // Try to parse
      const parser = new Parser(tokens);
      let ast = parser.parse() as any as Ast;
      
      // Store AST for later use
      documentASTs.set(uri, ast);
      
      // Collect symbols from AST
      symbolProvider.collectSymbols(uri, ast);
      
      // Get diagnostics from analyzer
      const diagnostics = chaiAnalyzer.analyze(uri, ast);
      
      // Send diagnostics to VS Code
      connection.sendDiagnostics({ uri, diagnostics: diagnostics.map(d => convertToDiagnostic(d)) });
      
    } catch (parseError) {
      // Handle specific error cases with helpful messages
      const errorMessage = parseError instanceof Error ? parseError.message : String(parseError);
      connection.console.error(`Parser error: ${errorMessage}`);
      
      // Extract position information
      let line = 0;
      let character = 0;
      let errorLength = 1;
      
      // Find the token with the error
      if (errorMessage.includes("Missing expression after '=")) {
        // Find the equals sign in the text
        const equalPosition = findTokenInText(text, '=');
        if (equalPosition) {
          line = equalPosition.line;
          character = equalPosition.character + 1; // Position after the equals
          errorLength = 1;
        }
      } else if (errorMessage.includes("Unexpected token")) {
        // Extract the token name from the error message
        const tokenMatch = errorMessage.match(/Unexpected token '([^']+)'/);
        if (tokenMatch) {
          const tokenText = tokenMatch[1];
          const tokenPosition = findTokenInText(text, tokenText);
          if (tokenPosition) {
            line = tokenPosition.line;
            character = tokenPosition.character;
            errorLength = tokenText.length;
          }
        }
      } else if (errorMessage.includes("Unexpected character")) {
        // Extract the line number from the error message
        const lineMatch = errorMessage.match(/at line (\d+)/);
        if (lineMatch) {
          // Convert to 0-based line number for LSP
          line = parseInt(lineMatch[1], 10) - 1;
          
          // Get the problematic line
          const lines = text.split('\n');
          if (line >= 0 && line < lines.length) {
            const lineText = lines[line];
            
            // Try to find the unexpected character
            // First check if it's mentioned in the error message
            const charMatch = errorMessage.match(/character '([^']+)'/);
            if (charMatch) {
              const badChar = charMatch[1];
              const charIndex = lineText.indexOf(badChar);
              if (charIndex !== -1) {
                character = charIndex;
                errorLength = badChar.length;
              }
            } else {
              // If the character isn't explicitly mentioned, look for non-standard chars
              for (let i = 0; i < lineText.length; i++) {
                const char = lineText.charAt(i);
                // Check if it's a character that's not expected in your language
                // This regex includes common valid ChaiScript characters
                if (!/[a-zA-Z0-9_\s\(\)\{\}\[\]=\.;:,+\-*\/!&|<>"%]/.test(char)) {
                  character = i;
                  errorLength = 1;
                  break;
                }
              }
            }
            
            connection.console.log(`Found unexpected character at line ${line}, char ${character}`);
          }
        }
      } else if (errorMessage.includes("Invalid assignment target")) {
        // Extract the variable name from the error message
        const variableMatch = errorMessage.match(/Invalid assignment target '([^']+)'/);
        if (variableMatch) {
          const invalidVariable = variableMatch[1];
          connection.console.log(`Found invalid variable: ${invalidVariable}`);
        }
      }
      
      // Create a diagnostic for the parse error
      const diagnostic: Diagnostic = {
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line, character },
          end: { line, character: character + errorLength }
        },
        message: errorMessage,
        source: 'ChaiScript Parser'
      };
      
      // Send the diagnostic to VS Code
      connection.sendDiagnostics({
        uri: textDocument.uri,
        diagnostics: [diagnostic]
      });
      
      // Try to get a partial AST if possible
      if (parseError instanceof Error && 'partialAst' in parseError) {
        const partialAst = (parseError as any).partialAst;
        if (partialAst) {
          documentASTs.set(uri, partialAst);
          symbolProvider.collectSymbols(uri, partialAst);
        }
      }
    }
  } catch (e) {
    connection.console.error(`General error validating ${textDocument.uri}: ${e}`);
    connection.sendDiagnostics({
      uri: textDocument.uri,
      diagnostics: [{
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 10 }
        },
        message: `Language server error: ${e}`,
        source: 'ChaiScript'
      }]
    });
  }
}

// Add a semantic tokens provider
connection.languages.semanticTokens.on((params) => {
  const uri = params.textDocument.uri;
  const document = documents.get(uri);
  
  if (!document) {
    return Promise.resolve({ data: [] });
  }
  
  return getSemanticTokens(uri, document);
});

connection.onInitialize((params: InitializeParams): InitializeResult => {
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: {
        resolveProvider: true,
        triggerCharacters: ['.']
      },
      hoverProvider: true,
      definitionProvider: true,
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      codeActionProvider: {
        codeActionKinds: [CodeActionKind.QuickFix]
      },
      documentFormattingProvider: true,
      semanticTokensProvider: {
        legend: {
          tokenTypes,
          tokenModifiers
        },
        full: true,
        range: false
      },
      referencesProvider: true,
      // Add workspace support for Crabviz:
      workspace: {
        workspaceFolders: {
          supported: true,
          changeNotifications: true
        }
      },
      executeCommandProvider: {
        commands: [
          'crabviz.getCodeStructure',
          'crabviz.getMetrics',
          'crabviz.exportGraph',
          'crabviz.showReferences',
          'crabviz.showCallGraph',
          'crabviz.showSymbols',
          'crabviz.getGraphData',
          'chaiscript.sendToCrabviz'
        ]
      }
    }
  };
});

connection.onExecuteCommand((params: ExecuteCommandParams) => {
  connection.console.log(`Executing command: ${params.command}`);
  
  switch (params.command) {
    case 'chaiscript.visualizeReferences':
      return handleVisualizeReferences(params.arguments);
    
    case 'chaiscript.visualizeSymbols':
      return handleVisualizeSymbols(params.arguments);
    
    case 'chaiscript.generateCallGraph':
      return handleGenerateCallGraph(params.arguments);

    case 'crabviz.getCodeStructure':
      return handleGetCodeStructure(params.arguments);
    
    case 'crabviz.getMetrics':
      return handleGetMetrics(params.arguments);
    
    case 'crabviz.exportGraph':
      return handleExportGraph(params.arguments);

    case 'crabviz.showReferences':
      return handleCrabvizShowReferences(params.arguments);
    
    case 'crabviz.showCallGraph':
      return handleCrabvizShowCallGraph(params.arguments);
    
    case 'crabviz.showSymbols':
      return handleCrabvizShowSymbols(params.arguments);
    
    case 'crabviz.getGraphData':
      return handleCrabvizGetGraphData(params.arguments);
    
    case 'chaiscript.sendToCrabviz':
      return handleSendToCrabviz(params.arguments);
    
    default:
      connection.console.log(`Unknown command: ${params.command}`);
      return null;
  }
});

// Add these new handler functions:

function handleCrabvizShowReferences(args: any[] | undefined) {
  connection.console.log('Crabviz: Showing references...');
  
  if (!args || args.length < 3) {
    return { success: false, message: 'Invalid arguments. Expected: [uri, line, character]' };
  }
  
  const [uri, line, character] = args;
  
  try {
    // Generate reference data
    const refResult = handleVisualizeReferences([uri, line, character]);
    if (!refResult.success) {
      return refResult;
    }
    
    // Send notification to Crabviz
    connection.sendNotification('crabviz/displayGraph', {
      command: 'showReferences',
      type: 'references',
      language: 'chaiscript',
      uri: uri,
      data: refResult.data,
      metadata: {
        position: { line, character },
        timestamp: new Date().toISOString()
      }
    });
    
    return {
      success: true,
      message: 'References data sent to Crabviz',
      data: refResult.data
    };
    
  } catch (error) {
    connection.console.error(`Error in Crabviz showReferences: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleCrabvizShowCallGraph(args: any[] | undefined) {
  connection.console.log('Crabviz: Showing call graph...');
  
  if (!args || args.length < 1) {
    return { success: false, message: 'Invalid arguments. Expected: [uri]' };
  }
  
  const [uri] = args;
  
  try {
    // Generate call graph data
    const callResult = handleGenerateCallGraph([uri]);
    if (!callResult.success) {
      return callResult;
    }
    
    // Send notification to Crabviz
    connection.sendNotification('crabviz/displayGraph', {
      command: 'showCallGraph',
      type: 'callgraph',
      language: 'chaiscript',
      uri: uri,
      data: callResult.data,
      metadata: {
        timestamp: new Date().toISOString()
      }
    });
    
    return {
      success: true,
      message: 'Call graph data sent to Crabviz',
      data: callResult.data
    };
    
  } catch (error) {
    connection.console.error(`Error in Crabviz showCallGraph: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleCrabvizShowSymbols(args: any[] | undefined) {
  connection.console.log('Crabviz: Showing symbols...');
  
  if (!args || args.length < 1) {
    return { success: false, message: 'Invalid arguments. Expected: [uri]' };
  }
  
  const [uri] = args;
  
  try {
    // Generate symbol data
    const symbolResult = handleVisualizeSymbols([uri]);
    if (!symbolResult.success) {
      return symbolResult;
    }
    
    // Send notification to Crabviz
    connection.sendNotification('crabviz/displayGraph', {
      command: 'showSymbols',
      type: 'symbols',
      language: 'chaiscript',
      uri: uri,
      data: symbolResult.data,
      metadata: {
        timestamp: new Date().toISOString()
      }
    });
    
    return {
      success: true,
      message: 'Symbol data sent to Crabviz',
      data: symbolResult.data
    };
    
  } catch (error) {
    connection.console.error(`Error in Crabviz showSymbols: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleCrabvizGetGraphData(args: any[] | undefined) {
  connection.console.log('Crabviz: Getting graph data...');
  
  if (!args || args.length < 2) {
    return { success: false, message: 'Invalid arguments. Expected: [uri, graphType]' };
  }
  
  const [uri, graphType] = args;
  
  try {
    let graphData;
    let result;
    
    switch (graphType) {
      case 'references':
        if (args.length < 4) {
          return { success: false, message: 'References require line and character' };
        }
        result = handleVisualizeReferences([uri, args[2], args[3]]);
        break;
        
      case 'callgraph':
        result = handleGenerateCallGraph([uri]);
        break;
        
      case 'symbols':
        result = handleVisualizeSymbols([uri]);
        break;
        
      default:
        return { success: false, message: `Unknown graph type: ${graphType}` };
    }
    
    if (!result.success) {
      return result;
    }
    
    // Format data for Crabviz
    const crabvizData = {
      type: graphType,
      language: 'chaiscript',
      uri: uri,
      fileName: path.basename(URI.parse(uri).fsPath),
      graph: result.data && ('graph' in result.data ? result.data.graph : result.data.callGraph),
      stats: result.data && 'stats' in result.data ? result.data.stats : undefined,
      metadata: {
        timestamp: new Date().toISOString(),
        nodeCount: (
          result.data
            ? ('graph' in result.data
                ? result.data.graph?.nodes?.length ?? 0
                : result.data.callGraph?.nodes?.length ?? 0)
            : 0
        ),
        edgeCount: (
          result.data
            ? ('graph' in result.data
                ? result.data.graph?.edges?.length ?? 0
                : result.data.callGraph?.edges?.length ?? 0)
            : 0
        )
      }
    };
    
    return {
      success: true,
      message: `Graph data prepared for Crabviz`,
      data: crabvizData
    };
    
  } catch (error) {
    connection.console.error(`Error in Crabviz getGraphData: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleSendToCrabviz(args: any[] | undefined) {
  connection.console.log('Sending data to Crabviz...');
  
  if (!args || args.length < 2) {
    return { success: false, message: 'Invalid arguments. Expected: [command, data]' };
  }
  
  const [command, data] = args;
  
  try {
    // Send notification to Crabviz extension
    connection.sendNotification('crabviz/receiveData', {
      command: command,
      language: 'chaiscript',
      data: data,
      timestamp: new Date().toISOString()
    });
    
    // Also send a workspace command to trigger Crabviz
    connection.sendRequest('workspace/executeCommand', {
      command: 'crabviz.displayData',
      arguments: [command, data]
    });
    
    return {
      success: true,
      message: `Data sent to Crabviz via ${command}`,
      data: { command, dataSize: JSON.stringify(data).length }
    };
    
  } catch (error) {
    connection.console.error(`Error sending to Crabviz: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleGetCodeStructure(args: any[] | undefined) {
  connection.console.log('Getting code structure for Crabviz...');
  
  if (!args || args.length < 1) {
    return { success: false, message: 'Invalid arguments. Expected: [uri]' };
  }
  
  const [uri] = args;
  
  try {
    const document = documents.get(uri);
    if (!document) {
      return { success: false, message: 'Document not found' };
    }
    
    const symbols = symbolProvider.getDocumentSymbols(uri);
    const ast = documentASTs.get(uri);
    
    // Create Crabviz-compatible structure
    const crabvizStructure = {
      type: 'codeStructure',
      language: 'chaiscript',
      uri: uri,
      fileName: path.basename(URI.parse(uri).fsPath),
      timestamp: new Date().toISOString(),
      structure: {
        nodes: symbols.map(symbol => ({
          id: `${symbol.name}_${symbol.location.range.start.line}`,
          name: symbol.name,
          type: ChaiSymbolKind[symbol.kind]?.toLowerCase?.() || String(symbol.kind),
          location: {
            line: symbol.location.range.start.line + 1,
            character: symbol.location.range.start.character,
            endLine: symbol.location.range.end.line + 1,
            endCharacter: symbol.location.range.end.character
          },
          properties: {
            symbolType: symbol.type || 'unknown',
            documentation: symbol.documentation || '',
            complexity: symbol.kind === ChaiSymbolKind.Function ? calculateComplexity(ast, symbol.name) : 1,
            children: symbol.children?.length || 0
          }
        })),
        relationships: extractRelationships(symbols, ast)
      }
    };
    
    return {
      success: true,
      message: 'Code structure extracted for Crabviz',
      data: crabvizStructure
    };
    
  } catch (error) {
    connection.console.error(`Error getting code structure: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleGetMetrics(args: any[] | undefined) {
  connection.console.log('Getting metrics for Crabviz...');
  
  if (!args || args.length < 1) {
    return { success: false, message: 'Invalid arguments. Expected: [uri]' };
  }
  
  const [uri] = args;
  
  try {
    const document = documents.get(uri);
    if (!document) {
      return { success: false, message: 'Document not found' };
    }
    
    const symbols = symbolProvider.getDocumentSymbols(uri);
    const ast = documentASTs.get(uri);
    const text = document.getText();
    
    // Calculate various code metrics
    const metrics = {
      type: 'metrics',
      uri: uri,
      fileName: path.basename(URI.parse(uri).fsPath),
      timestamp: new Date().toISOString(),
      basic: {
        linesOfCode: text.split('\n').length,
        charactersCount: text.length,
        symbolsCount: symbols.length,
        functionsCount: symbols.filter(s => s.kind === ChaiSymbolKind.Function).length,
        classesCount: symbols.filter(s => s.kind === ChaiSymbolKind.Class).length,
        variablesCount: symbols.filter(s => s.kind === ChaiSymbolKind.Variable).length
      },
      complexity: {
        averageComplexity: calculateAverageComplexity(symbols, ast),
        maxComplexity: calculateMaxComplexity(symbols, ast),
        totalComplexity: calculateTotalComplexity(symbols, ast),
        complexityDistribution: getComplexityDistribution(symbols, ast)
      },
      quality: {
        documentationCoverage: calculateDocumentationCoverage(symbols),
        averageFunctionLength: calculateAverageFunctionLength(symbols, text),
        duplicateSymbols: findDuplicateSymbols(symbols)
      }
    };
    
    return {
      success: true,
      message: 'Metrics calculated for Crabviz',
      data: metrics
    };
    
  } catch (error) {
    connection.console.error(`Error getting metrics: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

function handleExportGraph(args: any[] | undefined) {
  connection.console.log('Exporting graph for Crabviz...');
  
  if (!args || args.length < 2) {
    return { success: false, message: 'Invalid arguments. Expected: [uri, format]' };
  }
  
  const [uri, format] = args; // format can be 'json', 'graphml', 'dot', etc.
  
  try {
    const document = documents.get(uri);
    if (!document) {
      return { success: false, message: 'Document not found' };
    }
    
    // Get the call graph data
    const callGraphResult = handleGenerateCallGraph([uri]);
    if (!callGraphResult.success) {
      return callGraphResult;
    }
    
    const callGraphData = callGraphResult.data;
    
    // Convert to requested format
    let exportData;
    switch (format.toLowerCase()) {
      case 'json':
        exportData = JSON.stringify(callGraphData, null, 2);
        break;
        
      case 'graphml':
        exportData = convertToGraphML(callGraphData);
        break;
        
      case 'dot':
        exportData = convertToDot(callGraphData);
        break;
        
      case 'cytoscape':
        exportData = convertToCytoscape(callGraphData);
        break;
        
      default:
        return { success: false, message: `Unsupported format: ${format}` };
    }
    
    return {
      success: true,
      message: `Graph exported in ${format} format`,
      data: {
        format: format,
        content: exportData,
        fileName: `${path.basename(URI.parse(uri).fsPath, '.chai')}_graph.${format}`,
        timestamp: new Date().toISOString()
      }
    };
    
  } catch (error) {
    connection.console.error(`Error exporting graph: ${error}`);
    return { success: false, message: `Error: ${error}` };
  }
}

// Helper functions for metrics and export

function calculateComplexity(ast: any, functionName: string): number {
  const metrics = calculateFunctionMetrics(ast, functionName);
  return metrics.complexity;
}

function extractRelationships(symbols: ChaiSymbol[], ast: any): any[] {
  const relationships = [];
  
  // Extract parent-child relationships
  for (const symbol of symbols) {
    if (symbol.children && symbol.children.length > 0) {
      for (const child of symbol.children) {
        relationships.push({
          type: 'contains',
          from: `${symbol.name}_${symbol.location.range.start.line}`,
          to: `${child.name}_${child.location.range.start.line}`,
          properties: {
            relationship: 'parent-child'
          }
        });
      }
    }
  }
  
  // Extract function call relationships from AST
  if (ast) {
    // This would need to be implemented based on your AST structure
    // Similar to the analyzeCallRelationships function
  }
  
  return relationships;
}

function calculateAverageComplexity(symbols: ChaiSymbol[], ast: any): number {
  const functions = symbols.filter(s => s.kind === ChaiSymbolKind.Function);
  if (functions.length === 0) return 0;
  
  const totalComplexity = functions.reduce((sum, func) => {
    return sum + calculateComplexity(ast, func.name);
  }, 0);
  
  return totalComplexity / functions.length;
}

function calculateMaxComplexity(symbols: ChaiSymbol[], ast: any): number {
  const functions = symbols.filter(s => s.kind === ChaiSymbolKind.Function);
  if (functions.length === 0) return 0;
  
  return Math.max(...functions.map(func => calculateComplexity(ast, func.name)));
}

function calculateTotalComplexity(symbols: ChaiSymbol[], ast: any): number {
  const functions = symbols.filter(s => s.kind === ChaiSymbolKind.Function);
  return functions.reduce((sum, func) => sum + calculateComplexity(ast, func.name), 0);
}

function getComplexityDistribution(symbols: ChaiSymbol[], ast: any): { [key: string]: number } {
  const functions = symbols.filter(s => s.kind === ChaiSymbolKind.Function);
  const distribution: { [key: string]: number } = {
    'low (1-3)': 0,
    'medium (4-7)': 0,
    'high (8-10)': 0,
    'very high (11+)': 0
  };
  
  for (const func of functions) {
    const complexity = calculateComplexity(ast, func.name);
    if (complexity <= 3) distribution['low (1-3)']++;
    else if (complexity <= 7) distribution['medium (4-7)']++;
    else if (complexity <= 10) distribution['high (8-10)']++;
    else distribution['very high (11+)']++;
  }
  
  return distribution;
}

function calculateDocumentationCoverage(symbols: ChaiSymbol[]): number {
  const documented = symbols.filter(s => s.documentation && s.documentation.trim().length > 0);
  return symbols.length > 0 ? documented.length / symbols.length : 0;
}

function calculateAverageFunctionLength(symbols: ChaiSymbol[], text: string): number {
  const functions = symbols.filter(s => s.kind === ChaiSymbolKind.Function);
  if (functions.length === 0) return 0;
  
  const lines = text.split('\n');
  const totalLines = functions.reduce((sum, func) => {
    const startLine = func.location.range.start.line;
    const endLine = func.location.range.end.line;
    return sum + (endLine - startLine + 1);
  }, 0);
  
  return totalLines / functions.length;
}

function findDuplicateSymbols(symbols: ChaiSymbol[]): string[] {
  const nameCount = new Map<string, number>();
  const duplicates: string[] = [];
  
  for (const symbol of symbols) {
    const count = nameCount.get(symbol.name) || 0;
    nameCount.set(symbol.name, count + 1);
    
    if (count === 1) { // Second occurrence
      duplicates.push(symbol.name);
    }
  }
  
  return duplicates;
}

function convertToGraphML(callGraphData: any): string {
  // Convert call graph data to GraphML format
  let graphml = `<?xml version="1.0" encoding="UTF-8"?>
<graphml xmlns="http://graphml.graphdrawing.org/xmlns"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns
         http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">
  <key id="name" for="node" attr.name="name" attr.type="string"/>
  <key id="type" for="node" attr.name="type" attr.type="string"/>
  <key id="relationship" for="edge" attr.name="relationship" attr.type="string"/>
  <graph id="G" edgedefault="directed">
`;
  
  // Add nodes
  for (const node of callGraphData.callGraph.nodes) {
    graphml += `    <node id="${node.id}">
      <data key="name">${node.label}</data>
      <data key="type">${node.type}</data>
    </node>
`;
  }
  
  // Add edges
  for (const edge of callGraphData.callGraph.edges) {
    graphml += `    <edge source="${edge.from}" target="${edge.to}">
      <data key="relationship">${edge.relationship || edge.type}</data>
    </edge>
`;
  }
  
  graphml += `  </graph>
</graphml>`;
  
  return graphml;
}

function convertToDot(callGraphData: any): string {
  // Convert call graph data to DOT format
  let dot = `digraph G {
  rankdir=TB;
  node [shape=box, style=rounded];
  
`;
  
  // Add nodes
  for (const node of callGraphData.callGraph.nodes) {
    const color = node.color || '#95A5A6';
    dot += `  "${node.id}" [label="${node.label}", fillcolor="${color}", style="filled"];\n`;
  }
  
  dot += '\n';
  
  // Add edges
  for (const edge of callGraphData.callGraph.edges) {
    const label = edge.relationship || edge.type;
    dot += `  "${edge.from}" -> "${edge.to}" [label="${label}"];\n`;
  }
  
  dot += '}';
  
  return dot;
}

function convertToCytoscape(callGraphData: any): string {
  // Convert call graph data to Cytoscape.js format
  const cytoscapeData = {
    elements: {
      nodes: callGraphData.callGraph.nodes.map((node: any) => ({
        data: {
          id: node.id.toString(),
          label: node.label,
          type: node.type,
          color: node.color || '#95A5A6'
        }
      })),
      edges: callGraphData.callGraph.edges.map((edge: any) => ({
        data: {
          id: `${edge.from}-${edge.to}`,
          source: edge.from.toString(),
          target: edge.to.toString(),
          type: edge.type,
          relationship: edge.relationship
        }
      }))
    },
    style: [
      {
        selector: 'node',
        style: {
          'background-color': 'data(color)',
          'label': 'data(label)',
          'text-valign': 'center',
          'text-halign': 'center'
        }
      },
      {
        selector: 'edge',
        style: {
          'width': 2,
          'line-color': '#ccc',
          'target-arrow-color': '#ccc',
          'target-arrow-shape': 'triangle'
        }
      }
    ]
  };
  
  return JSON.stringify(cytoscapeData, null, 2);
}

function handleVisualizeReferences(args: any[] | undefined) {
  connection.console.log('Generating reference visualization...');
  
  if (!args || args.length < 3) {
    connection.console.log('Invalid arguments for visualizeReferences');
    return { success: false, message: 'Invalid arguments. Expected: [uri, line, character]' };
  }
  
  const [uri, line, character] = args;
  connection.console.log(`Visualizing references for ${uri} at ${line}:${character}`);
  
  try {
    // Get the document
    const document = documents.get(uri);
    if (!document) {
      connection.console.log(`Document not found: ${uri}`);
      return { success: false, message: 'Document not found' };
    }
    
    // Get word at position
    const wordRange = getWordRangeAtPosition(document, { line, character });
    if (!wordRange) {
      connection.console.log('No word found at position');
      return { success: false, message: 'No word at position' };
    }
    
    const word = document.getText(wordRange);
    connection.console.log(`Finding references for word: "${word}"`);
    
    // Find all references to this symbol
    const references = symbolProvider.findReferences(uri, word, line, character);
    
    connection.console.log(`Found ${references.length} references for visualization`);
    
    if (references.length === 0) {
      return { 
        success: true, 
        message: 'No references found',
        data: {
          symbol: word,
          references: [],
          graph: {
            nodes: [],
            edges: []
          }
        }
      };
    }
    
    // Process references to create visualization data
    const nodes = [];
    const edges = [];
    const fileGroups = new Map<string, any[]>();
    
    // Group references by file
    for (const ref of references) {
      const normalizedUri = normalizeUri(ref.uri);
      
      if (!fileGroups.has(normalizedUri)) {
        fileGroups.set(normalizedUri, []);
      }
      fileGroups.get(normalizedUri)!.push(ref);
    }
    
    // Create nodes for each file containing references
    let nodeId = 0;
    const fileNodeMap = new Map<string, number>();
    
    for (const [fileUri, fileRefs] of fileGroups) {
      try {
        const fsPath = URI.parse(fileUri).fsPath;
        const fileName = path.basename(fsPath);
        
        // Create a node for this file
        const fileNodeId = nodeId++;
        fileNodeMap.set(fileUri, fileNodeId);
        
        nodes.push({
          id: fileNodeId,
          label: fileName,
          type: 'file',
          uri: fileUri,
          referenceCount: fileRefs.length,
          references: fileRefs.map(ref => ({
            line: ref.range.start.line + 1, // Convert to 1-based for display
            character: ref.range.start.character,
            range: ref.range
          }))
        });
        
        // Create nodes for each reference in this file
        for (let i = 0; i < fileRefs.length; i++) {
          const ref = fileRefs[i];
          const refNodeId = nodeId++;
          
          // Get the line text for context
          const content = getDocumentText(fileUri);
          let lineText = '';
          if (content) {
            const lines = content.split(/\r?\n/);
            if (ref.range.start.line < lines.length) {
              lineText = lines[ref.range.start.line].trim();
            }
          }
          
          nodes.push({
            id: refNodeId,
            label: `${word} (line ${ref.range.start.line + 1})`,
            type: 'reference',
            parentFile: fileNodeId,
            line: ref.range.start.line + 1,
            character: ref.range.start.character,
            lineText: lineText,
            range: ref.range
          });
          
          // Create edge from file to reference
          edges.push({
            from: fileNodeId,
            to: refNodeId,
            type: 'contains'
          });
        }
      } catch (error) {
        connection.console.error(`Error processing file ${fileUri}: ${error}`);
      }
    }
    
    // Create edges between files if they reference the same symbol
    const fileUris = Array.from(fileGroups.keys());
    for (let i = 0; i < fileUris.length; i++) {
      for (let j = i + 1; j < fileUris.length; j++) {
        const file1Id = fileNodeMap.get(fileUris[i]);
        const file2Id = fileNodeMap.get(fileUris[j]);
        
        if (file1Id !== undefined && file2Id !== undefined) {
          edges.push({
            from: file1Id,
            to: file2Id,
            type: 'cross-reference',
            symbol: word
          });
        }
      }
    }
    
    // Create summary statistics
    const stats = {
      totalReferences: references.length,
      totalFiles: fileGroups.size,
      symbol: word,
      originalLocation: {
        uri: uri,
        line: line + 1,
        character: character
      }
    };
    
    const visualizationData = {
      symbol: word,
      stats: stats,
      references: references.map(ref => ({
        uri: normalizeUri(ref.uri),
        range: ref.range,
        line: ref.range.start.line + 1,
        character: ref.range.start.character
      })),
      graph: {
        nodes: nodes,
        edges: edges
      },
      fileGroups: Array.from(fileGroups.entries()).map(([uri, refs]) => ({
        uri: uri,
        fileName: path.basename(URI.parse(uri).fsPath),
        referenceCount: refs.length,
        references: refs
      }))
    };
    
    connection.console.log(`Generated visualization data: ${nodes.length} nodes, ${edges.length} edges`);
    
    return { 
      success: true, 
      message: `Generated reference visualization for "${word}" with ${references.length} references across ${fileGroups.size} files`,
      data: visualizationData
    };
    
  } catch (error) {
    connection.console.error(`Error in handleVisualizeReferences: ${error}`);
    return { 
      success: false, 
      message: `Error generating reference visualization: ${error}` 
    };
  }
}

function handleVisualizeSymbols(args: any[] | undefined) {
  connection.console.log('Generating symbol visualization...');
  
  if (!args || args.length < 1) {
    connection.console.log('Invalid arguments for visualizeSymbols');
    return { success: false, message: 'Invalid arguments. Expected: [uri]' };
  }
  
  const [uri] = args;
  connection.console.log(`Visualizing symbols for ${uri}`);
  
  try {
    // Get the document
    const document = documents.get(uri);
    if (!document) {
      connection.console.log(`Document not found: ${uri}`);
      return { success: false, message: 'Document not found' };
    }
    
    // Get all symbols in the document
    const symbols = symbolProvider.getDocumentSymbols(uri);
    
    connection.console.log(`Found ${symbols.length} symbols for visualization`);
    
    if (symbols.length === 0) {
      return {
        success: true,
        message: 'No symbols found',
        data: {
          uri: uri,
          symbols: [],
          graph: {
            nodes: [],
            edges: []
          }
        }
      };
    }
    
    // Process symbols to create visualization data
    const nodes = [];
    const edges = [];
    let nodeId = 0;
    const symbolNodeMap = new Map<string, number>();
    
    // Group symbols by type
    const symbolGroups = {
      classes: symbols.filter(s => s.kind === ChaiSymbolKind.Class),
      functions: symbols.filter(s => s.kind === ChaiSymbolKind.Function),
      methods: symbols.filter(s => s.kind === ChaiSymbolKind.Method),
      variables: symbols.filter(s => s.kind === ChaiSymbolKind.Variable),
      properties: symbols.filter(s => s.kind === ChaiSymbolKind.Property),
      modules: symbols.filter(s => s.kind === ChaiSymbolKind.Module),
      interfaces: symbols.filter(s => s.kind === ChaiSymbolKind.Interface)
    };
    
    // Create category nodes
    const categoryNodes = new Map<string, number>();
    
    if (symbolGroups.classes.length > 0) {
      const categoryId = nodeId++;
      categoryNodes.set('classes', categoryId);
      nodes.push({
        id: categoryId,
        label: `Classes (${symbolGroups.classes.length})`,
        type: 'category',
        category: 'classes',
        count: symbolGroups.classes.length,
        color: '#FF6B6B'
      });
    }
    
    if (symbolGroups.functions.length > 0) {
      const categoryId = nodeId++;
      categoryNodes.set('functions', categoryId);
      nodes.push({
        id: categoryId,
        label: `Functions (${symbolGroups.functions.length})`,
        type: 'category',
        category: 'functions',
        count: symbolGroups.functions.length,
        color: '#4ECDC4'
      });
    }
    
    if (symbolGroups.variables.length > 0) {
      const categoryId = nodeId++;
      categoryNodes.set('variables', categoryId);
      nodes.push({
        id: categoryId,
        label: `Variables (${symbolGroups.variables.length})`,
        type: 'category',
        category: 'variables',
        count: symbolGroups.variables.length,
        color: '#45B7D1'
      });
    }
    
    if (symbolGroups.methods.length > 0) {
      const categoryId = nodeId++;
      categoryNodes.set('methods', categoryId);
      nodes.push({
        id: categoryId,
        label: `Methods (${symbolGroups.methods.length})`,
        type: 'category',
        category: 'methods',
        count: symbolGroups.methods.length,
        color: '#F7DC6F'
      });
    }
    
    // Create nodes for each symbol
    for (const symbol of symbols) {
      const symbolId = nodeId++;
      symbolNodeMap.set(symbol.name, symbolId);
      
      // Get the line text for context
      const content = getDocumentText(uri);
      let lineText = '';
      if (content) {
        const lines = content.split(/\r?\n/);
        const lineIndex = symbol.location.range.start.line;
        if (lineIndex < lines.length) {
          lineText = lines[lineIndex].trim();
        }
      }
      
      // Determine symbol color based on kind
      let symbolColor = '#95A5A6';
      switch (symbol.kind) {
        case ChaiSymbolKind.Class: symbolColor = '#E74C3C'; break;
        case ChaiSymbolKind.Function: symbolColor = '#2ECC71'; break;
        case ChaiSymbolKind.Method: symbolColor = '#F39C12'; break;
        case ChaiSymbolKind.Variable: symbolColor = '#3498DB'; break;
        case ChaiSymbolKind.Property: symbolColor = '#9B59B6'; break;
        case ChaiSymbolKind.Module: symbolColor = '#1ABC9C'; break;
        case ChaiSymbolKind.Interface: symbolColor = '#E67E22'; break;
      }
      
      nodes.push({
        id: symbolId,
        label: symbol.name,
        type: 'symbol',
        symbolKind: symbol.kind,
        line: symbol.location.range.start.line + 1,
        character: symbol.location.range.start.character,
        lineText: lineText,
        range: symbol.location.range,
        color: symbolColor,
        documentation: symbol.documentation || '',
        symbolType: symbol.type || 'unknown',
        hasChildren: symbol.children && symbol.children.length > 0,
        childCount: symbol.children ? symbol.children.length : 0
      });
      
      // Connect to appropriate category
      let categoryKey = '';
      switch (symbol.kind) {
        case ChaiSymbolKind.Class: categoryKey = 'classes'; break;
        case ChaiSymbolKind.Function: categoryKey = 'functions'; break;
        case ChaiSymbolKind.Method: categoryKey = 'methods'; break;
        case ChaiSymbolKind.Variable: categoryKey = 'variables'; break;
        case ChaiSymbolKind.Property: categoryKey = 'variables'; break;
        case ChaiSymbolKind.Module: categoryKey = 'functions'; break;
        case ChaiSymbolKind.Interface: categoryKey = 'classes'; break;
      }
      
      const categoryId = categoryNodes.get(categoryKey);
      if (categoryId !== undefined) {
        edges.push({
          from: categoryId,
          to: symbolId,
          type: 'contains',
          category: categoryKey
        });
      }
      
      // Create child nodes for nested symbols
      if (symbol.children && symbol.children.length > 0) {
        for (const child of symbol.children) {
          const childId = nodeId++;
          
          // Get child line text
          let childLineText = '';
          if (content) {
            const lines = content.split(/\r?\n/);
            const childLineIndex = child.location.range.start.line;
            if (childLineIndex < lines.length) {
              childLineText = lines[childLineIndex].trim();
            }
          }
          
          let childColor = '#BDC3C7';
          switch (child.kind) {
            case ChaiSymbolKind.Method: childColor = '#F39C12'; break;
            case ChaiSymbolKind.Property: childColor = '#9B59B6'; break;
            case ChaiSymbolKind.Variable: childColor = '#3498DB'; break;
          }
          
          nodes.push({
            id: childId,
            label: child.name,
            type: 'child-symbol',
            symbolKind: child.kind,
            parent: symbolId,
            line: child.location.range.start.line + 1,
            character: child.location.range.start.character,
            lineText: childLineText,
            range: child.location.range,
            color: childColor,
            documentation: child.documentation || '',
            symbolType: child.type || 'unknown'
          });
          
          // Connect child to parent
          edges.push({
            from: symbolId,
            to: childId,
            type: 'parent-child',
            relationship: 'contains'
          });
        }
      }
    }
    
    // Analyze symbol relationships (function calls, variable usage, etc.)
    const ast = documentASTs.get(uri);
    if (ast) {
      analyzeSymbolRelationships(ast, symbols, nodes, edges, symbolNodeMap);
    }
    
    // Create summary statistics
    const stats = {
      totalSymbols: symbols.length,
      classes: symbolGroups.classes.length,
      functions: symbolGroups.functions.length,
      methods: symbolGroups.methods.length,
      variables: symbolGroups.variables.length,
      properties: symbolGroups.properties.length,
      modules: symbolGroups.modules.length,
      interfaces: symbolGroups.interfaces.length,
      fileName: path.basename(URI.parse(uri).fsPath),
      uri: uri
    };
    
    const visualizationData = {
      uri: uri,
      fileName: path.basename(URI.parse(uri).fsPath),
      stats: stats,
      symbols: symbols.map(symbol => ({
        name: symbol.name,
        kind: symbol.kind,
        type: symbol.type,
        line: symbol.location.range.start.line + 1,
        character: symbol.location.range.start.character,
        range: symbol.location.range,
        children: symbol.children ? symbol.children.length : 0
      })),
      symbolGroups: {
        classes: symbolGroups.classes.map(s => ({ name: s.name, line: s.location.range.start.line + 1 })),
        functions: symbolGroups.functions.map(s => ({ name: s.name, line: s.location.range.start.line + 1 })),
        methods: symbolGroups.methods.map(s => ({ name: s.name, line: s.location.range.start.line + 1 })),
        variables: symbolGroups.variables.map(s => ({ name: s.name, line: s.location.range.start.line + 1 }))
      },
      graph: {
        nodes: nodes,
        edges: edges
      }
    };
    
    connection.console.log(`Generated symbol visualization: ${nodes.length} nodes, ${edges.length} edges`);
    
    return {
      success: true,
      message: `Generated symbol visualization for "${path.basename(URI.parse(uri).fsPath)}" with ${symbols.length} symbols`,
      data: visualizationData
    };
    
  } catch (error) {
    connection.console.error(`Error in handleVisualizeSymbols: ${error}`);
    return {
      success: false,
      message: `Error generating symbol visualization: ${error}`
    };
  }
}

// Helper function to analyze symbol relationships
function analyzeSymbolRelationships(
  ast: any, 
  symbols: ChaiSymbol[], 
  nodes: any[], 
  edges: any[], 
  symbolNodeMap: Map<string, number>
): void {
  // This function analyzes the AST to find relationships between symbols
  // such as function calls, variable assignments, class inheritance, etc.
  
  try {
    if (ast.type === "program" && ast.declarations) {
      for (const decl of ast.declarations) {
        analyzeDeclarationRelationships(decl, symbols, edges, symbolNodeMap);
      }
    }
  } catch (error) {
    connection.console.error(`Error analyzing symbol relationships: ${error}`);
  }
}

// Helper function to analyze declaration relationships
function analyzeDeclarationRelationships(
  node: any,
  symbols: ChaiSymbol[],
  edges: any[],
  symbolNodeMap: Map<string, number>
): void {
  if (!node || typeof node !== 'object') return;
  
  try {
    switch (node.type) {
      case "functionDeclaration":
        // Analyze function body for variable usage and function calls
        if (node.body && node.name) {
          const functionNodeId = symbolNodeMap.get(node.name.lexeme);
          if (functionNodeId !== undefined) {
            analyzeFunctionBody(node.body, functionNodeId, edges, symbolNodeMap);
          }
        }
        break;
        
      case "classDeclaration":
        // Analyze class methods and their relationships
        if (node.methods && node.name) {
          const classNodeId = symbolNodeMap.get(node.name.lexeme);
          if (classNodeId !== undefined) {
            for (const method of node.methods) {
              if (method.name) {
                const methodNodeId = symbolNodeMap.get(method.name.lexeme);
                if (methodNodeId !== undefined) {
                  // Methods belong to their class
                  edges.push({
                    from: classNodeId,
                    to: methodNodeId,
                    type: 'class-method',
                    relationship: 'owns'
                  });
                }
              }
            }
          }
        }
        break;
        
      case "variableDeclaration":
        // Analyze variable initializers for dependencies
        if (node.initializer && node.name) {
          const varNodeId = symbolNodeMap.get(node.name.lexeme);
          if (varNodeId !== undefined) {
            analyzeExpression(node.initializer, varNodeId, edges, symbolNodeMap, 'initializes');
          }
        }
        break;
    }
  } catch (error) {
    connection.console.error(`Error analyzing declaration: ${error}`);
  }
}

// Helper function to analyze function body
function analyzeFunctionBody(
  body: any,
  functionNodeId: number,
  edges: any[],
  symbolNodeMap: Map<string, number>
): void {
  if (!body || !body.statements) return;
  
  try {
    for (const stmt of body.statements) {
      if (stmt.type === "expressionStatement" && stmt.expression) {
        analyzeExpression(stmt.expression, functionNodeId, edges, symbolNodeMap, 'uses');
      } else if (stmt.type === "variableDeclaration") {
        // Function declares a local variable
        if (stmt.name) {
          const varNodeId = symbolNodeMap.get(stmt.name.lexeme);
          if (varNodeId !== undefined) {
            edges.push({
              from: functionNodeId,
              to: varNodeId,
              type: 'declares',
              relationship: 'local-variable'
            });
          }
        }
      }
    }
  } catch (error) {
    connection.console.error(`Error analyzing function body: ${error}`);
  }
}

// Helper function to analyze expressions for symbol usage
function analyzeExpression(
  expr: any,
  sourceNodeId: number,
  edges: any[],
  symbolNodeMap: Map<string, number>,
  relationship: string
): void {
  if (!expr || typeof expr !== 'object') return;
  
  try {
    switch (expr.type) {
      case "identifier":
        if (expr.lexeme) {
          const targetNodeId = symbolNodeMap.get(expr.lexeme);
          if (targetNodeId !== undefined && targetNodeId !== sourceNodeId) {
            edges.push({
              from: sourceNodeId,
              to: targetNodeId,
              type: 'symbol-reference',
              relationship: relationship
            });
          }
        }
        break;
        
      case "callExpression":
        if (expr.callee && expr.callee.lexeme) {
          const calleeNodeId = symbolNodeMap.get(expr.callee.lexeme);
          if (calleeNodeId !== undefined && calleeNodeId !== sourceNodeId) {
            edges.push({
              from: sourceNodeId,
              to: calleeNodeId,
              type: 'function-call',
              relationship: 'calls'
            });
          }
        }
        
        // Analyze arguments
        if (expr.arguments && Array.isArray(expr.arguments)) {
          for (const arg of expr.arguments) {
            analyzeExpression(arg, sourceNodeId, edges, symbolNodeMap, 'argument');
          }
        }
        break;
        
      case "memberExpression":
        if (expr.object) {
          analyzeExpression(expr.object, sourceNodeId, edges, symbolNodeMap, 'accesses');
        }
        break;
        
      case "assignmentExpression":
        if (expr.left) {
          analyzeExpression(expr.left, sourceNodeId, edges, symbolNodeMap, 'assigns-to');
        }
        if (expr.right) {
          analyzeExpression(expr.right, sourceNodeId, edges, symbolNodeMap, 'assigns-from');
        }
        break;
    }
  } catch (error) {
    connection.console.error(`Error analyzing expression: ${error}`);
  }
}

function handleGenerateCallGraph(args: any[] | undefined) {
  connection.console.log('Generating call graph...');
  
  if (!args || args.length < 1) {
    connection.console.log('Invalid arguments for generateCallGraph');
    return { success: false, message: 'Invalid arguments. Expected: [uri] or [uri, scope]' };
  }
  
  const [uri, scope = 'document'] = args; // scope can be 'document', 'workspace', or 'symbol'
  connection.console.log(`Generating call graph for ${uri} with scope: ${scope}`);
  
  try {
    // Get the document
    const document = documents.get(uri);
    if (!document) {
      connection.console.log(`Document not found: ${uri}`);
      return { success: false, message: 'Document not found' };
    }
    
    // Get all symbols in the document
    const symbols = symbolProvider.getDocumentSymbols(uri);
    const ast = documentASTs.get(uri);
    
    connection.console.log(`Found ${symbols.length} symbols for call graph analysis`);
    
    if (symbols.length === 0 && !ast) {
      return {
        success: true,
        message: 'No symbols or AST found',
        data: {
          uri: uri,
          callGraph: {
            nodes: [],
            edges: [],
            clusters: []
          }
        }
      };
    }
    
    // Initialize call graph data structures
    const nodes = [];
    const edges = [];
    const clusters = [];
    let nodeId = 0;
    
    // Maps to track symbols and their relationships
    const symbolNodeMap = new Map<string, number>();
    const functionCalls = new Map<string, Set<string>>(); // caller -> callees
    const functionCallees = new Map<string, Set<string>>(); // callee -> callers
    const variableUsage = new Map<string, Set<string>>(); // variable -> functions that use it
    const classHierarchy = new Map<string, Set<string>>(); // class -> methods
    
    // First pass: Create nodes for all functions, methods, and classes
    for (const symbol of symbols) {
      const symbolId = nodeId++;
      symbolNodeMap.set(symbol.name, symbolId);
      
      // Get the line text for context
      const content = getDocumentText(uri);
      let lineText = '';
      if (content) {
        const lines = content.split(/\r?\n/);
        const lineIndex = symbol.location.range.start.line;
        if (lineIndex < lines.length) {
          lineText = lines[lineIndex].trim();
        }
      }
      
      // Determine node properties based on symbol kind
      let nodeType = 'symbol';
      let nodeColor = '#95A5A6';
      let nodeShape = 'ellipse';
      let isCallable = false;
      
      switch (symbol.kind) {
        case ChaiSymbolKind.Function:
          nodeType = 'function';
          nodeColor = '#2ECC71';
          nodeShape = 'box';
          isCallable = true;
          functionCalls.set(symbol.name, new Set());
          functionCallees.set(symbol.name, new Set());
          break;
          
        case ChaiSymbolKind.Method:
          nodeType = 'method';
          nodeColor = '#F39C12';
          nodeShape = 'box';
          isCallable = true;
          functionCalls.set(symbol.name, new Set());
          functionCallees.set(symbol.name, new Set());
          break;
          
        case ChaiSymbolKind.Class:
          nodeType = 'class';
          nodeColor = '#E74C3C';
          nodeShape = 'diamond';
          classHierarchy.set(symbol.name, new Set());
          break;
          
        case ChaiSymbolKind.Variable:
          nodeType = 'variable';
          nodeColor = '#3498DB';
          nodeShape = 'ellipse';
          variableUsage.set(symbol.name, new Set());
          break;
          
        case ChaiSymbolKind.Property:
          nodeType = 'property';
          nodeColor = '#9B59B6';
          nodeShape = 'ellipse';
          break;
      }
      
      // Calculate complexity metrics
      let complexity = 1;
      let callCount = 0;
      
      if (isCallable && ast) {
        const metrics = calculateFunctionMetrics(ast, symbol.name);
        complexity = metrics.complexity;
        callCount = metrics.callCount;
      }
      
      nodes.push({
        id: symbolId,
        label: symbol.name,
        type: nodeType,
        symbolKind: symbol.kind,
        line: symbol.location.range.start.line + 1,
        character: symbol.location.range.start.character,
        lineText: lineText,
        range: symbol.location.range,
        color: nodeColor,
        shape: nodeShape,
        isCallable: isCallable,
        complexity: complexity,
        callCount: callCount,
        documentation: symbol.documentation || '',
        symbolType: symbol.type || 'unknown',
        hasChildren: symbol.children && symbol.children.length > 0,
        childCount: symbol.children ? symbol.children.length : 0,
        // Visual properties for call graph
        size: Math.max(10, Math.min(50, 10 + callCount * 2)), // Size based on call count
        borderWidth: complexity > 5 ? 3 : 1, // Thick border for complex functions
        opacity: isCallable ? 1.0 : 0.7
      });
      
      // Add child symbols (methods in classes, parameters in functions)
      if (symbol.children && symbol.children.length > 0) {
        for (const child of symbol.children) {
          const childId = nodeId++;
          
          let childNodeType = 'parameter';
          let childColor = '#BDC3C7';
          let childShape = 'ellipse';
          
          switch (child.kind) {
            case ChaiSymbolKind.Method:
              childNodeType = 'method';
              childColor = '#F39C12';
              childShape = 'box';
              classHierarchy.get(symbol.name)?.add(child.name);
              functionCalls.set(child.name, new Set());
              functionCallees.set(child.name, new Set());
              break;
              
            case ChaiSymbolKind.Property:
              childNodeType = 'property';
              childColor = '#9B59B6';
              break;
              
            case ChaiSymbolKind.Variable:
              childNodeType = 'parameter';
              childColor = '#85C1E9';
              variableUsage.set(child.name, new Set());
              break;
          }
          
          nodes.push({
            id: childId,
            label: child.name,
            type: childNodeType,
            symbolKind: child.kind,
            parent: symbolId,
            parentName: symbol.name,
            line: child.location.range.start.line + 1,
            character: child.location.range.start.character,
            range: child.location.range,
            color: childColor,
            shape: childShape,
            size: 8,
            opacity: 0.8
          });
          
          symbolNodeMap.set(child.name, childId);
          
          // Connect child to parent
          edges.push({
            from: symbolId,
            to: childId,
            type: 'contains',
            relationship: 'parent-child',
            color: '#BDC3C7',
            width: 1,
            dashes: true
          });
        }
      }
    }
    
    // Second pass: Analyze AST for function calls and relationships
    if (ast) {
      analyzeCallRelationships(ast, functionCalls, functionCallees, variableUsage, symbolNodeMap);
    }
    
    // Third pass: Create edges for function calls
    for (const [caller, callees] of functionCalls) {
      const callerNodeId = symbolNodeMap.get(caller);
      if (callerNodeId === undefined) continue;
      
      for (const callee of callees) {
        const calleeNodeId = symbolNodeMap.get(callee);
        if (calleeNodeId === undefined) continue;
        
        // Calculate edge weight based on call frequency (simplified)
        const weight = 1; // Could be enhanced to count actual call frequency
        
        edges.push({
          from: callerNodeId,
          to: calleeNodeId,
          type: 'function-call',
          relationship: 'calls',
          color: '#2ECC71',
          width: Math.max(1, weight),
          arrows: 'to',
          smooth: { type: 'cubicBezier', forceDirection: 'horizontal' }
        });
      }
    }
    
    // Fourth pass: Create edges for variable usage
    for (const [variable, users] of variableUsage) {
      const variableNodeId = symbolNodeMap.get(variable);
      if (variableNodeId === undefined) continue;
      
      for (const user of users) {
        const userNodeId = symbolNodeMap.get(user);
        if (userNodeId === undefined) continue;
        
        edges.push({
          from: userNodeId,
          to: variableNodeId,
          type: 'variable-usage',
          relationship: 'uses',
          color: '#3498DB',
          width: 1,
          arrows: 'to',
          dashes: [5, 5]
        });
      }
    }
    
    // Fifth pass: Create clusters for better visualization
    const classClusters = new Map<string, any>();
    let clusterId = 0;
    
    for (const [className, methods] of classHierarchy) {
      const classNodeId = symbolNodeMap.get(className);
      if (classNodeId === undefined) continue;
      
      const cluster = {
        id: clusterId++,
        label: `Class: ${className}`,
        color: { background: '#FFE5E5', border: '#E74C3C' },
        nodes: [classNodeId]
      };
      
      // Add methods to the cluster
      for (const method of methods) {
        const methodNodeId = symbolNodeMap.get(method);
        if (methodNodeId !== undefined) {
          cluster.nodes.push(methodNodeId);
        }
      }
      
      clusters.push(cluster);
      classClusters.set(className, cluster);
    }
    
    // Analyze call graph metrics
    const metrics = analyzeCallGraphMetrics(nodes, edges, functionCalls, functionCallees);
    
    // Create summary statistics
    const stats = {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      totalClusters: clusters.length,
      functions: nodes.filter(n => n.type === 'function').length,
      methods: nodes.filter(n => n.type === 'method').length,
      classes: nodes.filter(n => n.type === 'class').length,
      variables: nodes.filter(n => n.type === 'variable').length,
      maxComplexity: Math.max(...nodes.filter(n => typeof n.complexity === 'number').map(n => n.complexity as number)),
      averageComplexity: nodes.filter(n => typeof n.complexity === 'number').reduce((sum, n) => sum + (n.complexity as number), 0) / nodes.filter(n => typeof n.complexity === 'number').length,
      cyclomaticComplexity: metrics.cyclomaticComplexity,
      maxCallDepth: metrics.maxCallDepth,
      stronglyConnectedComponents: metrics.stronglyConnectedComponents,
      fileName: path.basename(URI.parse(uri).fsPath),
      uri: uri
    };
    
    const callGraphData = {
      uri: uri,
      fileName: path.basename(URI.parse(uri).fsPath),
      scope: scope,
      stats: stats,
      metrics: metrics,
      callGraph: {
        nodes: nodes,
        edges: edges,
        clusters: clusters
      },
      functionCalls: Object.fromEntries(
        Array.from(functionCalls.entries()).map(([k, v]) => [k, Array.from(v)])
      ),
      variableUsage: Object.fromEntries(
        Array.from(variableUsage.entries()).map(([k, v]) => [k, Array.from(v)])
      ),
      classHierarchy: Object.fromEntries(
        Array.from(classHierarchy.entries()).map(([k, v]) => [k, Array.from(v)])
      )
    };
    
    connection.console.log(`Generated call graph: ${nodes.length} nodes, ${edges.length} edges, ${clusters.length} clusters`);
    
    return {
      success: true,
      message: `Generated call graph for "${path.basename(URI.parse(uri).fsPath)}" with ${nodes.length} nodes and ${edges.length} relationships`,
      data: callGraphData
    };
    
  } catch (error) {
    connection.console.error(`Error in handleGenerateCallGraph: ${error}`);
    return {
      success: false,
      message: `Error generating call graph: ${error}`
    };
  }
}

// Helper function to analyze call relationships in AST
function analyzeCallRelationships(
  ast: any,
  functionCalls: Map<string, Set<string>>,
  functionCallees: Map<string, Set<string>>,
  variableUsage: Map<string, Set<string>>,
  symbolNodeMap: Map<string, number>
): void {
  try {
    if (ast.type === "program" && ast.declarations) {
      for (const decl of ast.declarations) {
        analyzeDeclarationForCalls(decl, functionCalls, functionCallees, variableUsage, symbolNodeMap);
      }
    }
  } catch (error) {
    connection.console.error(`Error analyzing call relationships: ${error}`);
  }
}

// Helper function to analyze declarations for function calls
function analyzeDeclarationForCalls(
  node: any,
  functionCalls: Map<string, Set<string>>,
  functionCallees: Map<string, Set<string>>,
  variableUsage: Map<string, Set<string>>,
  symbolNodeMap: Map<string, number>,
  currentFunction?: string
): void {
  if (!node || typeof node !== 'object') return;
  
  try {
    switch (node.type) {
      case "functionDeclaration":
        const functionName = node.name?.lexeme;
        if (functionName && node.body) {
          analyzeFunctionBodyForCalls(node.body, functionName, functionCalls, functionCallees, variableUsage, symbolNodeMap);
        }
        break;
        
      case "classDeclaration":
        if (node.methods && Array.isArray(node.methods)) {
          for (const method of node.methods) {
            if (method.name?.lexeme && method.body) {
              const methodName = method.name.lexeme;
              analyzeFunctionBodyForCalls(method.body, methodName, functionCalls, functionCallees, variableUsage, symbolNodeMap);
            }
          }
        }
        break;
        
      case "callExpression":
        if (currentFunction && node.callee?.lexeme) {
          const callee = node.callee.lexeme;
          functionCalls.get(currentFunction)?.add(callee);
          
          if (!functionCallees.has(callee)) {
            functionCallees.set(callee, new Set());
          }
          functionCallees.get(callee)?.add(currentFunction);
        }
        
        // Analyze arguments
        if (node.arguments && Array.isArray(node.arguments)) {
          for (const arg of node.arguments) {
            analyzeDeclarationForCalls(arg, functionCalls, functionCallees, variableUsage, symbolNodeMap, currentFunction);
          }
        }
        break;
        
      case "identifier":
        if (currentFunction && node.lexeme) {
          // Check if this identifier refers to a variable
          if (variableUsage.has(node.lexeme)) {
            variableUsage.get(node.lexeme)?.add(currentFunction);
          }
        }
        break;
        
      case "memberExpression":
        if (node.object) {
          analyzeDeclarationForCalls(node.object, functionCalls, functionCallees, variableUsage, symbolNodeMap, currentFunction);
        }
        if (node.property) {
          analyzeDeclarationForCalls(node.property, functionCalls, functionCallees, variableUsage, symbolNodeMap, currentFunction);
        }
        break;
        
      case "assignmentExpression":
        if (node.left) {
          analyzeDeclarationForCalls(node.left, functionCalls, functionCallees, variableUsage, symbolNodeMap, currentFunction);
        }
        if (node.right) {
          analyzeDeclarationForCalls(node.right, functionCalls, functionCallees, variableUsage, symbolNodeMap, currentFunction);
        }
        break;
    }
  } catch (error) {
    connection.console.error(`Error analyzing declaration for calls: ${error}`);
  }
}

// Helper function to analyze function body for calls
function analyzeFunctionBodyForCalls(
  body: any,
  functionName: string,
  functionCalls: Map<string, Set<string>>,
  functionCallees: Map<string, Set<string>>,
  variableUsage: Map<string, Set<string>>,
  symbolNodeMap: Map<string, number>
): void {
  if (!body || !body.statements) return;
  
  try {
    for (const stmt of body.statements) {
      analyzeDeclarationForCalls(stmt, functionCalls, functionCallees, variableUsage, symbolNodeMap, functionName);
    }
  } catch (error) {
    connection.console.error(`Error analyzing function body for calls: ${error}`);
  }
}

// Helper function to calculate function metrics
function calculateFunctionMetrics(ast: any, functionName: string): { complexity: number, callCount: number } {
  let complexity = 1; // Base complexity
  let callCount = 0;
  
  try {
    // Find the function in the AST
    const functionNode = findFunctionInAst(ast, functionName);
    if (!functionNode || !functionNode.body) {
      return { complexity, callCount };
    }
    
    // Calculate cyclomatic complexity
    complexity += countControlFlowStatements(functionNode.body);
    
    // Count function calls
    callCount = countFunctionCalls(functionNode.body);
    
  } catch (error) {
    connection.console.error(`Error calculating function metrics: ${error}`);
  }
  
  return { complexity, callCount };
}

// Helper function to find a function in the AST
function findFunctionInAst(ast: any, functionName: string): any {
  if (!ast || !ast.declarations) return null;
  
  for (const decl of ast.declarations) {
    if (decl.type === "functionDeclaration" && decl.name?.lexeme === functionName) {
      return decl;
    }
    
    if (decl.type === "classDeclaration" && decl.methods) {
      for (const method of decl.methods) {
        if (method.name?.lexeme === functionName) {
          return method;
        }
      }
    }
  }
  
  return null;
}

// Helper function to count control flow statements for complexity
function countControlFlowStatements(body: any): number {
  let count = 0;
  
  if (!body || !body.statements) return count;
  
  for (const stmt of body.statements) {
    switch (stmt.type) {
      case "ifStatement":
        count++;
        if (stmt.thenBranch) count += countControlFlowStatements(stmt.thenBranch);
        if (stmt.elseBranch) count += countControlFlowStatements(stmt.elseBranch);
        break;
        
      case "whileStatement":
      case "forStatement":
        count++;
        if (stmt.body) count += countControlFlowStatements(stmt.body);
        break;
        
      case "blockStatement":
        count += countControlFlowStatements(stmt);
        break;
    }
  }
  
  return count;
}

// Helper function to count function calls
function countFunctionCalls(body: any): number {
  let count = 0;
  
  if (!body || !body.statements) return count;
  
  for (const stmt of body.statements) {
    count += countCallsInNode(stmt);
  }
  
  return count;
}

// Helper function to count calls in a node
function countCallsInNode(node: any): number {
  if (!node || typeof node !== 'object') return 0;
  
  let count = 0;
  
  if (node.type === "callExpression") {
    count++;
  }
  
  // Recursively count in child nodes
  for (const key in node) {
    if (node.hasOwnProperty(key) && typeof node[key] === 'object') {
      if (Array.isArray(node[key])) {
        for (const item of node[key]) {
          count += countCallsInNode(item);
        }
      } else {
        count += countCallsInNode(node[key]);
      }
    }
  }
  
  return count;
}

// Helper function to analyze call graph metrics
function analyzeCallGraphMetrics(
  nodes: any[],
  edges: any[],
  functionCalls: Map<string, Set<string>>,
  functionCallees: Map<string, Set<string>>
): any {
  // Calculate various call graph metrics
  let maxCallDepth = 0;
  let cyclomaticComplexity = 0;
  
  // Calculate maximum call depth using DFS
  const callableNodes = nodes.filter(n => n.isCallable);
  for (const node of callableNodes) {
    const depth = calculateCallDepth(node.label, functionCalls, new Set());
    maxCallDepth = Math.max(maxCallDepth, depth);
  }
  
  // Calculate overall cyclomatic complexity
  cyclomaticComplexity = nodes.reduce((sum, node) => sum + (node.complexity || 0), 0);
  
  // Find strongly connected components (cycles in call graph)
  const stronglyConnectedComponents = findStronglyConnectedComponents(functionCalls);
  
  return {
    maxCallDepth,
    cyclomaticComplexity,
    stronglyConnectedComponents: stronglyConnectedComponents.length,
    averageCallsPerFunction: callableNodes.length > 0 ? 
      Array.from(functionCalls.values()).reduce((sum, calls) => sum + calls.size, 0) / callableNodes.length : 0,
    mostCalledFunction: findMostCalledFunction(functionCallees),
    callGraphDensity: callableNodes.length > 1 ? 
      edges.filter(e => e.type === 'function-call').length / (callableNodes.length * (callableNodes.length - 1)) : 0
  };
}

// Helper function to calculate call depth
function calculateCallDepth(
  functionName: string,
  functionCalls: Map<string, Set<string>>,
  visited: Set<string>
): number {
  if (visited.has(functionName)) {
    return 0; // Avoid infinite recursion
  }
  
  visited.add(functionName);
  
  const callees = functionCalls.get(functionName);
  if (!callees || callees.size === 0) {
    visited.delete(functionName);
    return 1;
  }
  
  let maxDepth = 0;
  for (const callee of callees) {
    const depth = calculateCallDepth(callee, functionCalls, visited);
    maxDepth = Math.max(maxDepth, depth);
  }
  
  visited.delete(functionName);
  return 1 + maxDepth;
}

// Helper function to find strongly connected components
function findStronglyConnectedComponents(functionCalls: Map<string, Set<string>>): string[][] {
  // Simplified implementation - could be enhanced with Tarjan's algorithm
  const components: string[][] = [];
  const visited = new Set<string>();
  
  for (const func of functionCalls.keys()) {
    if (!visited.has(func)) {
      const component: string[] = [];
      dfsForSCC(func, functionCalls, visited, component);
      if (component.length > 1) {
        components.push(component);
      }
    }
  }
  
  return components;
}

// Helper function for SCC DFS
function dfsForSCC(
  func: string,
  functionCalls: Map<string, Set<string>>,
  visited: Set<string>,
  component: string[]
): void {
  visited.add(func);
  component.push(func);
  
  const callees = functionCalls.get(func);
  if (callees) {
    for (const callee of callees) {
      if (!visited.has(callee)) {
        dfsForSCC(callee, functionCalls, visited, component);
      }
    }
  }
}

// Helper function to find most called function
function findMostCalledFunction(functionCallees: Map<string, Set<string>>): { name: string, callCount: number } {
  let mostCalled = { name: '', callCount: 0 };
  
  for (const [func, callers] of functionCallees) {
    if (callers.size > mostCalled.callCount) {
      mostCalled = { name: func, callCount: callers.size };
    }
  }
  
  return mostCalled;
}

connection.onInitialized(() => {
  connection.console.log('ChaiScript Language Server initialized');
 
  // Set the document text provider for the symbol provider
  symbolProvider.setDocumentTextProvider(uri => getDocumentText(uri));
});

// Add these after your onInitialized handler:

// Handle notifications from Crabviz
connection.onNotification('crabviz/requestData', (params) => {
  connection.console.log('Crabviz requesting data: ' + JSON.stringify(params));
  
  const { uri, type, position } = params;
  
  try {
    let result;
    
    switch (type) {
      case 'references':
        if (position) {
          result = handleVisualizeReferences([uri, position.line, position.character]);
        }
        break;
        
      case 'callgraph':
        result = handleGenerateCallGraph([uri]);
        break;
        
      case 'symbols':
        result = handleVisualizeSymbols([uri]);
        break;
        
      case 'structure':
        result = handleGetCodeStructure([uri]);
        break;
        
      case 'metrics':
        result = handleGetMetrics([uri]);
        break;
    }
    
    if (result && result.success) {
      // Send response back to Crabviz
      connection.sendNotification('crabviz/dataResponse', {
        requestId: params.requestId,
        type: type,
        data: result.data,
        success: true
      });
    } else {
      connection.sendNotification('crabviz/dataResponse', {
        requestId: params.requestId,
        type: type,
        error: result?.message || 'Unknown error',
        success: false
      });
    }
  } catch (error) {
    connection.console.error(`Error handling Crabviz request: ${error}`);
    connection.sendNotification('crabviz/dataResponse', {
      requestId: params.requestId,
      type: type,
      error: String(error),
      success: false
    });
  }
});

// Handle Crabviz ready notification
connection.onNotification('crabviz/ready', () => {
  connection.console.log('Crabviz extension is ready');
  
  // Send initial capabilities to Crabviz
  connection.sendNotification('crabviz/capabilities', {
    language: 'chaiscript',
    supports: {
      references: true,
      callGraph: true,
      symbols: true,
      metrics: true,
      structure: true,
      export: true
    },
    version: '1.0.0'
  });
});

connection.onDidChangeWatchedFiles((_change) => {
  connection.console.log('Watched files changed - refreshing symbols');
  
  // Re-parse affected files
  for (const change of _change.changes) {
    const uri = change.uri;
    const document = documents.get(uri);
    
    if (document) {
      // Re-validate the document to update symbols
      validateTextDocument(document);
    } else if (change.type === 1) { // FileChangeType.Created
      // Handle new files
      connection.console.log(`New file created: ${uri}`);
    } else if (change.type === 3) { // FileChangeType.Deleted
      // Handle deleted files
      connection.console.log(`File deleted: ${uri}`);
      documentASTs.delete(uri);
      symbolProvider.removeDocument(uri);
    }
  }
});

// This handler provides the initial list of completion items
connection.onCompletion(
  (_textDocumentPosition: TextDocumentPositionParams): CompletionItem[] => {
    const document = documents.get(_textDocumentPosition.textDocument.uri);
    if (!document) {
      return [];
    }
    
    const uri = document.uri;
    const position = _textDocumentPosition.position;
    
    // Get symbols that can be completed at this position
    const symbols = symbolProvider.getCompletions(uri, position.line, position.character);
    
    // Convert symbols to CompletionItems
    return symbols.map(symbol => {
      const item: CompletionItem = {
        label: symbol.name,
        kind: convertSymbolKindToCompletionItemKind(symbol.kind),
        detail: symbol.type || undefined,
        documentation: symbol.documentation || undefined
      };
      
      return item;
    });
  }
);

// Add this to your existing request handlers

// Handler for "Find All References" feature
function getWordRangeAtPosition(document: TextDocument, position: Position): Range | null {
  const lineText = document.getText({
    start: { line: position.line, character: 0 },
    end: { line: position.line + 1, character: 0 }
  }).replace(/\r\n?/g, '\n');

  // Simple regex to find word boundaries - adjust as needed for ChaiScript identifiers
  const wordPattern = /[a-zA-Z_][a-zA-Z0-9_]*/g;
  let match: RegExpExecArray | null;

  while ((match = wordPattern.exec(lineText)) !== null) {
    const startChar = match.index;
    const endChar = startChar + match[0].length;

    if (position.character >= startChar && position.character <= endChar) {
      // Use the imported Range and Position types to construct the return value
      return {
        start: { line: position.line, character: startChar },
        end: { line: position.line, character: endChar }
      };
    }
  }

  return null;
}

// Replace your current onReferences handler with this one:
connection.onReferences(async (params) => {
  connection.console.log(`References requested at position ${params.position.line}:${params.position.character} in ${params.textDocument.uri}`);
  connection.console.log(`URI format debugging: ${params.textDocument.uri}`);
  
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    connection.console.log('Document not found');
    return null;
  }
  
  // Get word at position
  const wordRange = getWordRangeAtPosition(document, params.position);
  if (!wordRange) {
    connection.console.log('No word at position');
    return null;
  }
  
  const word = document.getText(wordRange);
  connection.console.log(`Finding references for word: "${word}"`);
  
  try {
    // Find references
    const references = symbolProvider.findReferences(
      params.textDocument.uri,
      word,
      params.position.line,
      params.position.character
    );
    
    connection.console.log(`Found ${references.length} references to "${word}"`);
    
    // Debug the URI format for each reference
    if (references.length > 0) {
      connection.console.log(`First reference URI: ${references[0].uri}`);
      
      // Check if the reference URI matches the expected format
      const origUri = references[0].uri;
      if (origUri !== params.textDocument.uri && 
          !origUri.startsWith('file:///') && 
          origUri.includes(':')) {
        connection.console.log(`URI formats don't match. Converting...`);
      }
    }
    
    // Convert to VS Code's expected Location[] format with properly encoded URIs
    const locations = references.map(ref => {
  const normalizedUri = normalizeUri(ref.uri);
  const content = getDocumentText(normalizedUri);
  
  let lineText = '';
  if (content) {
    const lines = content.split(/\r?\n/);
    if (ref.range.start.line < lines.length) {
      lineText = lines[ref.range.start.line];
    }
  }
  
  return {
    uri: normalizedUri,
    range: ref.range
  };
});
    
    // Debug the first location
    if (locations.length > 0) {
      connection.console.log(`Final location URI: ${locations[0].uri}`);
    }
    
    return locations;
  } catch (error) {
    connection.console.error(`Error finding references: ${error}`);
    return null;
  }
});

// This handler resolves additional information for the completion item
connection.onCompletionResolve(
  (item: CompletionItem): CompletionItem => {
    return item;
  }
);

// This handler provides hover information
connection.onHover(
  (params: TextDocumentPositionParams): Hover | null => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
      return null;
    }
    
    const uri = document.uri;
    const position = params.position;
    
    // Find symbol at position
    const symbol = symbolProvider.findSymbolAtPosition(uri, position.line, position.character);
    if (!symbol) {
      return null;
    }
    
    // Generate hover content based on symbol info
    const content: MarkupContent = {
      kind: MarkupKind.Markdown,
      value: generateHoverContent(symbol)
    };
    
    return {
      contents: content
    };
  }
);

// This handler provides go-to definition
connection.onDefinition(
  (params: TextDocumentPositionParams): Definition | null => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
      return null;
    }
    
    const uri = document.uri;
    const position = params.position;
    
    // Get the word at position
    const wordRange = getWordRangeAtPosition(document, position);
    if (!wordRange) {
      return null;
    }
    
    const word = document.getText(wordRange);
    
    // Find definition of the symbol
    const symbol = symbolProvider.findDefinition(uri, word);
    if (!symbol) {
      return null;
    }
    
    // Convert to Location
    return Location.create(
      symbol.location.uri,
      symbol.location.range
    );
  }
);

// This handler provides document symbols (for outline view)
connection.onDocumentSymbol((params) => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const uri = params.textDocument.uri;
  const symbols = symbolProvider.getDocumentSymbols(uri);

  // Convert custom symbols to DocumentSymbol[]
  const documentSymbols = symbols.map(symbol => ({
    name: symbol.name,
    kind: convertSymbolKindToVSCodeSymbolKind(symbol.kind),
    range: symbol.location.range,
    selectionRange: symbol.location.range,
    detail: symbol.type || undefined,
    children: symbol.children
      ? symbol.children.map(child => ({
          name: child.name,
          kind: convertSymbolKindToVSCodeSymbolKind(child.kind),
          range: child.location.range,
          selectionRange: child.location.range,
          detail: child.type || undefined,
          children: []
        }))
      : []
  }));

  return documentSymbols;
});

// This handler provides workspace symbol search
connection.onWorkspaceSymbol(
  (params: WorkspaceSymbolParams): SymbolInformation[] => {
    const query = params.query.toLowerCase();
    const results: SymbolInformation[] = [];
    
    // Collect matching symbols across all documents
    for (const uri of documents.keys()) {
      const documentSymbols = symbolProvider.getDocumentSymbols(uri);
      
      for (const symbol of documentSymbols) {
        if (symbol.name.toLowerCase().includes(query)) {
          results.push(
            SymbolInformation.create(
              symbol.name,
              convertSymbolKindToVSCodeSymbolKind(symbol.kind),
              symbol.location.range,
              symbol.location.uri,
              symbol.containerName
            )
          );
        }
      }
    }
    
    return results;
  }
);

// This handler provides code actions (quick fixes)
connection.onCodeAction((params) => {
  const textDocument = documents.get(params.textDocument.uri);
  if (!textDocument) return [];
  
  const diagnostics = params.context.diagnostics;
  const codeActions: CodeAction[] = [];
  
  for (const diagnostic of diagnostics) {
    // Handle missing expression after equals
    if (diagnostic.message.includes("Missing expression after '=")) {
      const action: CodeAction = {
        title: "Add default value",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: {
                start: diagnostic.range.end,
                end: diagnostic.range.end
              },
              newText: " 0" // Add a default value
            }]
          }
        }
      };
      codeActions.push(action);
    } else if (diagnostic.message.includes("Unexpected token")) {
      // Suggest removing the unexpected token
      const action: CodeAction = {
        title: "Remove unexpected token",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: diagnostic.range,
              newText: "" // Remove the unexpected token
            }]
          }
        }
      };
      codeActions.push(action);
    } else if (diagnostic.message.includes("Unexpected character")) {
      // Suggest removing the unexpected character
      const action: CodeAction = {
        title: "Remove unexpected character",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: diagnostic.range,
              newText: "" // Remove the unexpected character
            }]
          }
        }
      };
      codeActions.push(action);
    } else if (diagnostic.message.includes("Can't assign to")) {
      // Suggest changing the assignment to a valid variable
      const action: CodeAction = {
        title: "Change assignment to valid variable",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: diagnostic.range,
              newText: "validVariableName" // Change to a valid variable name
            }]
          }
        }
      };
      codeActions.push(action);
    } else if (diagnostic.message.includes("Undefined variable")) {
      // Suggest declaring the variable
      const action: CodeAction = {
        title: "Declare variable",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: diagnostic.range,
              newText: "var " + diagnostic.message.split(" ")[2] + " = undefined;" // Declare the variable
            }]
          }
        }
      };
      codeActions.push(action);
    } else if (diagnostic.message.includes("Invalid assignment")) {
      // Suggest correcting the assignment operator
      const action: CodeAction = {
        title: "Correct assignment operator",
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [{
              range: diagnostic.range,
              newText: " = " // Change to a valid assignment
            }]
          }
        }
      };
      codeActions.push(action);
    }
  }
  
  return codeActions;
});

// Make the text document manager listen on the connection
// for open, change and close text document events
documents.listen(connection);

// Listen on the connection
connection.listen();