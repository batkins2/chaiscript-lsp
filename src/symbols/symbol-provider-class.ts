import { Ast, Token, Expression, VarDeclaration } from '../parser/types';
import { Scope, Symbol, SymbolKind, SymbolLocation, Position, Range } from './symbol';
import { SymbolCollector } from './symbol-visitor';
import { Parser } from '../parser/parser';
import { Lexer } from '../parser/lexer';

/**
 * Provides symbol information for ChaiScript documents
 */
export class SymbolProvider {
  private documentSymbols: Map<string, Scope> = new Map();
  // Add this field to track ASTs
  private documentAsts = new Map<string, Ast>();
  private referencesCache: Map<string, Map<string, SymbolLocation[]>> = new Map();
  private symbolTables: Map<string, Scope> = new Map();
  
  // Add this field and method:
  private documentTextProvider: ((uri: string) => string | null) | null = null;

  /**
   * Sets a function that provides document text for a URI
   */
  public setDocumentTextProvider(provider: (uri: string) => string | null): void {
    this.documentTextProvider = provider;
  }
  
  /**
   * Collects symbols from an AST and stores them for a document
   */
  public collectSymbols(uri: string, ast: Ast): void {
    try {
      // Create a new symbol collector
      const collector = new SymbolCollector(uri);
      
      // Visit the AST to collect symbols
      const scope = collector.visitAst(ast);
      
      // Store both the scope and the AST
      this.documentSymbols.set(uri, scope);
      this.documentAsts.set(uri, ast);  // Store the AST
      
      console.log(`Collected ${scope.getAllSymbols().length} symbols for ${uri}`);
    } catch (error) {
      console.error(`Error collecting symbols for ${uri}:`, error);
    }
  }
  
  /**
   * Gets all symbols defined in a document
   */
  public getDocumentSymbols(uri: string): Symbol[] {
    const scope = this.documentSymbols.get(uri);
    if (!scope) {
      console.log(`No symbols found for ${uri} in documentSymbols map`);
      return [];
    }
    
    // Get all top-level symbols without duplications
    const symbols = scope.getAllSymbols();
    
    // Log what we found to help diagnose issues
    console.log(`Found ${symbols.length} top-level symbols for ${uri}`);
    symbols.forEach(symbol => {
      console.log(`- ${symbol.name} (${symbol.kind}) with ${symbol.children?.length || 0} children`);
      if (symbol.kind === SymbolKind.Class) {
        symbol.children?.forEach(child => 
          console.log(`  - ${child.name} (${child.kind})`));
      }
    });
    
    return symbols;
  }
  
  /**
   * Gets hierarchical symbols from a scope
   * @returns An array of top-level symbols with children properly nested
   */
  private getHierarchicalSymbols(scope: Scope): Symbol[] {
    // Get local symbols in this scope
    const symbols = scope.getLocalSymbols();
    
    // For each child scope with an owner, add its local symbols as children
    for (const childScope of scope.getChildScopes()) {
      const owner = childScope.getOwner();
      if (owner) {
        // Find matching symbol in our list
        const parentSymbol = symbols.find(s => s.name === owner.name && s.kind === owner.kind);
        
        if (parentSymbol) {
          if (!parentSymbol.children) {
            parentSymbol.children = [];
          }
          
          // Get local symbols from child scope and add them as children
          parentSymbol.children.push(...childScope.getLocalSymbols());
        }
      }
    }
    
    return symbols;
  }
  
  /**
   * Finds the symbol at the given position in a document
   */
  public findSymbolAtPosition(uri: string, line: number, character: number): Symbol | null {
    const scope = this.documentSymbols.get(uri);
    if (!scope) return null;
    
    // Find the symbol at the given position
    const allSymbols = scope.getAllSymbols();
    let bestMatch: Symbol | null = null;
    let smallestArea = Number.MAX_SAFE_INTEGER;

    for (const symbol of allSymbols) {
      if (this.isPositionInSymbol(symbol, line, character)) {
        const area = this.getSymbolArea(symbol);
        if (area < smallestArea) {
          smallestArea = area;
          bestMatch = symbol;
        }
      }
    }
    return bestMatch;
  }
  
  /**
   * Calculate the area of a symbol's location range
   * Used to find the most specific (smallest) symbol at a position
   */
  private getSymbolArea(symbol: Symbol): number {
    const range = symbol.location.range;
    const width = range.end.character - range.start.character;
    const height = range.end.line - range.start.line + 1; // Add 1 to avoid 0 height
    return width * height;
  }
  
  /**
   * Finds the definition of a symbol by name
   */
  public findDefinition(uri: string, name: string, line?: number, character?: number): Symbol | null {
    // If line and character are provided, look for a more precise match
    if (line !== undefined && character !== undefined) {
      return this.findPreciseDefinition(uri, name, line, character);
    }
    
    // First check in current document
    const scope = this.documentSymbols.get(uri);
    if (scope) {
      const symbol = scope.resolve(name);
      if (symbol) {
        return symbol;
      }
    }
    
    // If not found, check all other documents
    for (const [docUri, docScope] of this.documentSymbols.entries()) {
      if (docUri !== uri) {
        const symbol = docScope.resolve(name);
        if (symbol) {
          return symbol;
        }
      }
    }
    
    return null;
  }
  
  /**
   * Find a more precise definition based on context at the given position
   */
  private findPreciseDefinition(uri: string, name: string, line: number, character: number): Symbol | null {
    // First check if it's a class member access (obj.member)
    const contextInfo = this.getContextAtPosition(uri, line, character);
    
    if (contextInfo && contextInfo.type === 'member' && contextInfo.className) {
      // Search for a class with this name
      const classSymbol = this.findSymbolByNameAndKind(contextInfo.className, SymbolKind.Class);
      
      if (classSymbol && classSymbol.children) {
        // Look for the member in the class's children
        const memberSymbol = classSymbol.children.find(child => 
          child.name === name && 
          (child.kind === SymbolKind.Method || child.kind === SymbolKind.Property)
        );
        
        if (memberSymbol) {
          return memberSymbol;
        }
      }
    }
    
    // Fall back to general definition search
    return this.findDefinition(uri, name);
  }
  
  /**
   * Gets the context at a specific position (e.g., inside a class, after a dot, etc.)
   */
  private getContextAtPosition(uri: string, line: number, character: number): {
    type: 'global' | 'class' | 'function' | 'member';
    className?: string;
    functionName?: string;
  } | null {
    // This would require more detailed analysis of the code
    // For now we'll return a simplified version
    
    // Check if this is part of a member access (obj.member)
    const document = this.getDocumentText(uri);
    if (!document) return null;
    
    const lines = document.split('\n');
    if (line >= lines.length) return null;
    
    const lineText = lines[line];
    
    // Check if there's a dot before the current position
    const textBeforeCursor = lineText.substring(0, character);
    const dotMatch = textBeforeCursor.match(/(\w+)\.(\w*)$/);
    
    if (dotMatch) {
      return {
        type: 'member',
        className: dotMatch[1]  // The object name before the dot
      };
    }
    
    return { type: 'global' };
  }
  
  /**
   * Find a symbol by name and kind across all documents
   */
  private findSymbolByNameAndKind(name: string, kind: SymbolKind): Symbol | null {
    for (const scope of this.documentSymbols.values()) {
      const symbols = this.getAllNestedSymbols(scope);
      const match = symbols.find(s => s.name === name && s.kind === kind);
      if (match) return match;
    }
    return null;
  }
  
  /**
   * Gets completion items for the given position
   */
  public getCompletions(uri: string, line: number, character: number): Symbol[] {
    const scope = this.documentSymbols.get(uri);
    if (!scope) {
      return [];
    }
    
    // Check if we're in a member access context (after a dot)
    const contextInfo = this.getContextAtPosition(uri, line, character);
    
    if (contextInfo && contextInfo.type === 'member' && contextInfo.className) {
      // Return class members for the object
      const classSymbol = this.findSymbolByNameAndKind(contextInfo.className, SymbolKind.Class);
      
      if (classSymbol && classSymbol.children) {
        return classSymbol.children;
      }
      
      return [];
    }
    
    // Otherwise return all accessible symbols from the current scope
    return scope.getAllAccessibleSymbols();
  }
  
  /**
   * Gets all workspaces symbols matching a query
   */
  public getWorkspaceSymbols(query: string): Symbol[] {
    const results: Symbol[] = [];
    const lowerQuery = query.toLowerCase();
    
    // Search all documents for symbols that match the query
    for (const scope of this.documentSymbols.values()) {
      const symbols = this.getAllNestedSymbols(scope);
      
      for (const symbol of symbols) {
        // Match by name
        if (symbol.name.toLowerCase().includes(lowerQuery)) {
          results.push(symbol);
          continue;
        }
        
        // Match by container name
        if (symbol.containerName && symbol.containerName.toLowerCase().includes(lowerQuery)) {
          results.push(symbol);
          continue;
        }
        
        // Match by documentation if available
        if (symbol.documentation && symbol.documentation.toLowerCase().includes(lowerQuery)) {
          results.push(symbol);
        }
      }
    }
    
    return results;
  }
  
  /**
   * Removes a document's symbols
   */
  public removeDocument(uri: string): void {
    this.documentSymbols.delete(uri);
    this.documentAsts.delete(uri);
    this.referencesCache.delete(uri);
  }
  
  /**
   * Gets a flat list of all symbols defined in a scope, including nested symbols
   */
  private getAllNestedSymbols(scope: Scope): Symbol[] {
    const result: Symbol[] = [];
    const symbols = scope.getAllSymbols();
    
    for (const symbol of symbols) {
      result.push(symbol);
      
      if (symbol.children) {
        result.push(...symbol.children);
      }
    }
    
    return result;
  }
  
  /**
   * Checks if a position is within a symbol's range
   */
  private isPositionInSymbol(symbol: Symbol, line: number, character: number): boolean {
    const range = symbol.location.range;
    
    // Check if position is within the symbol range
    if (line < range.start.line || line > range.end.line) {
      return false;
    }
    
    if (line === range.start.line && character < range.start.character) {
      return false;
    }
    
    if (line === range.end.line && character > range.end.character) {
      return false;
    }
    
    return true;
  }
  
  /**
   * Find all references to a symbol
   */
  public findReferences(uri: string, name: string, line: number, character: number): { uri: string, range: any }[] {
    console.log(`Finding references for '${name}' at ${line}:${character} in ${uri}`);
    
    // Get all references to this symbol across documents
    const references: { uri: string, range: any }[] = [];
    
    // Try to find the definition first to determine the symbol kind
    const sourceSymbol = this.findSymbolAtPosition(uri, line, character);
    const symbolName = sourceSymbol ? sourceSymbol.name : name;
    
    // For each document we have symbols for
    for (const [docUri, ast] of this.documentAsts.entries()) {
      console.log(`Searching for references in ${docUri}`);
      
      // Get the document text for context
      const documentText = this.getDocumentText(docUri);
      
      // Create a reference finder for this document
      const finder = new ReferencesFinder(symbolName, docUri, documentText);
      
      // Search for references in this document's AST
      const docRefs = finder.findReferences(ast);
      console.log(`Found ${docRefs.length} references in ${docUri}`);
      
      // Add all found references
      references.push(...docRefs);
    }
    
    console.log(`Total references found: ${references.length}`);
    return references;
  }
  
  /**
   * Find references in a specific document
   */
  private findReferencesInDocument(uri: string, symbol: Symbol, ast: Ast): { uri: string, range: any }[] {
    const references: { uri: string, range: any }[] = [];
    const documentText = this.getDocumentText(uri);
    const referenceFinder = new ReferencesFinder(symbol.name, uri, documentText);
    
    // Visit all declarations in the AST
    if (ast.declarations) {
      for (const decl of ast.declarations) {
        referenceFinder.visitNode(decl);
      }
    }
    
    // Get the references found by the visitor
    const foundReferences = referenceFinder.findReferences(ast);
    
    // Convert to the expected format
    for (const range of foundReferences) {
      references.push({ uri, range });
    }
    
    return references;
  }
  
  /**
   * Gets the hover information for a symbol
   */
  public getHoverInfo(symbol: Symbol): string {
    let info = `**${symbol.name}**`;
    
    switch (symbol.kind) {
      case SymbolKind.Function:
      case SymbolKind.Method:
        info += this.getFunctionHover(symbol);
        break;
        
      case SymbolKind.Variable:
      case SymbolKind.Property:
        info += this.getVariableHover(symbol);
        break;
        
      case SymbolKind.Parameter:
        info += this.getParameterHover(symbol);
        break;
        
      case SymbolKind.Class:
        info += this.getClassHover(symbol);
        break;
        
      case SymbolKind.Constant:
        info += this.getConstantHover(symbol);
        break;
        
      default:
        info += `\n\`${SymbolKind[symbol.kind]}\``;
    }
    
    if (symbol.documentation) {
      info += `\n\n${symbol.documentation}`;
    }
    
    return info;
  }
  
  /**
   * Creates function hover markdown
   */
  private getFunctionHover(symbol: Symbol): string {
    const isMethod = symbol.kind === SymbolKind.Method;
    let hover = '\n```chaiscript\n';
    hover += isMethod ? 'def ' : 'function ';
    hover += symbol.name;
    hover += '(';
    
    if (symbol.parameters) {
      const params = symbol.parameters.map(param => {
        let paramText = param.name;
        if (param.type) {
          paramText += `: ${param.type}`;
        }
        if (param.defaultValue) {
          paramText += ` = ${param.defaultValue}`;
        }
        return paramText;
      });
      hover += params.join(', ');
    }
    
    hover += ')';
    
    if (symbol.returnType) {
      hover += `: ${symbol.returnType}`;
    }
    
    hover += '\n```';
    
    // Add information about the containing class if it's a method
    if (isMethod && symbol.containerName) {
      hover += `\n\nMember of class \`${symbol.containerName}\``;
    }
    
    return hover;
  }
  
  /**
   * Creates variable hover markdown
   */
  private getVariableHover(symbol: Symbol): string {
    const isProperty = symbol.kind === SymbolKind.Property;
    let hover = '\n```chaiscript\n';
    hover += isProperty ? 'attr ' : 'var ';
    hover += symbol.name;
    
    if (symbol.type) {
      hover += `: ${symbol.type}`;
    }
    
    hover += '\n```';
    
    // Add information about the containing class if it's a property
    if (isProperty && symbol.containerName) {
      hover += `\n\nMember of class \`${symbol.containerName}\``;
    }
    
    return hover;
  }
  
  /**
   * Creates parameter hover markdown
   */
  private getParameterHover(symbol: Symbol): string {
    let hover = '\n```chaiscript\nparameter ';
    hover += symbol.name;
    
    if (symbol.type) {
      hover += `: ${symbol.type}`;
    }
    
    hover += '\n```';
    
    if (symbol.containerName) {
      hover += `\n\nParameter of \`${symbol.containerName}\``;
    }
    
    return hover;
  }
  
  /**
   * Creates class hover markdown
   */
  private getClassHover(symbol: Symbol): string {
    let hover = '\n```chaiscript\nclass ';
    hover += symbol.name;
    hover += '\n```';
    
    // Count methods and properties
    if (symbol.children) {
      const methods = symbol.children.filter(c => c.kind === SymbolKind.Method).length;
      const properties = symbol.children.filter(c => c.kind === SymbolKind.Property).length;
      
      hover += `\n\n${methods} method${methods !== 1 ? 's' : ''}, `;
      hover += `${properties} property/attribute${properties !== 1 ? 's' : ''}`;
    }
    
    return hover;
  }
  
  /**
   * Creates constant hover markdown
   */
  private getConstantHover(symbol: Symbol): string {
    let hover = '\n```chaiscript\nconst ';
    hover += symbol.name;
    
    if (symbol.type) {
      hover += `: ${symbol.type}`;
    }
    
    hover += '\n```';
    return hover;
  }
  
  /**
   * Gets the document text (for context analysis)
   */
  private getDocumentText(uri: string): string | null {
    if (this.documentTextProvider) {
      return this.documentTextProvider(uri);
    }
    return null;
  }
  
  /**
   * Parse a document to find all symbol occurrences
   * Used for finding references
   */
  public parseDocument(uri: string, text: string): Ast {
    const lexer = new Lexer(text);
    const tokens = lexer.scanTokens();
    const parser = new Parser(tokens);
    return parser.parse();
  }
}

/**
 * Helper class to find references to a symbol
 */
class ReferencesFinder {
  private symbolName: string;
  private references: { uri: string, range: any, lineText?: string }[] = [];
  private uri: string;
  private visitedNodes = new Set<string>();
  private documentText: string | null;
  private documentLines: string[] = [];
  
  constructor(symbolName: string, uri: string, documentText: string | null) {
    this.symbolName = symbolName;
    this.uri = uri;
    this.documentText = documentText;
    
    // Split the document text into lines for easy access
    if (documentText) {
      this.documentLines = documentText.split(/\r?\n/);
    }
  }
  
  /**
   * Find all references to a symbol in an AST
   */
  public findReferences(ast: Ast): { uri: string, range: any, lineText?: string }[] {
    this.references = [];
    this.visitedNodes.clear();
    
    try {
      // Validate the AST structure
      if (!ast || typeof ast !== 'object') {
        console.error('Invalid AST provided to ReferencesFinder');
        return [];
      }
      
      // Visit the AST to find references
      if (ast.type === 'program' && Array.isArray(ast.declarations)) {
        console.log(`Searching ${ast.declarations.length} top-level declarations`);
        
        for (const decl of ast.declarations) {
          this.visitNode(decl);
        }
      }
    } catch (error) {
      console.error(`Error searching for references: ${error}`);
    }
    
    return this.references;
  }
  
  /**
   * Visit an AST node and all its children
   */
  public visitNode(node: any): void {
    // Skip null/undefined nodes
    if (!node || typeof node !== 'object') return;
    
    try {
      // Generate a unique ID for this node to prevent infinite recursion
      const nodeId = this.getNodeId(node);
      if (this.visitedNodes.has(nodeId)) return;
      this.visitedNodes.add(nodeId);
      
      // Check if this node is a variable reference
      if (node.type === 'variable' && node.name && node.name.lexeme === this.symbolName) {
        this.addReference(node.name);
      }
      
      // Check if this node is a function/method call
      if (node.type === 'call' && node.callee) {
        // Direct function call
        if (node.callee.type === 'variable' && 
            node.callee.name && node.callee.name.lexeme === this.symbolName) {
          this.addReference(node.callee.name);
        }
        
        // Method call (obj.method())
        if (node.callee.type === 'get' && 
            node.callee.name && node.callee.name.lexeme === this.symbolName) {
          this.addReference(node.callee.name);
        }
        
        // Visit the callee for nested expressions
        this.visitNode(node.callee);
        
        // Visit all arguments
        if (Array.isArray(node.arguments)) {
          for (const arg of node.arguments) {
            this.visitNode(arg);
          }
        }
      }
      
      // Check if this node is a property access
      if (node.type === 'get' && node.name && node.name.lexeme === this.symbolName) {
        this.addReference(node.name);
        // Visit the object too
        this.visitNode(node.object);
      }
      
      // Check if this node is a property assignment
      if (node.type === 'set' && node.name && node.name.lexeme === this.symbolName) {
        this.addReference(node.name);
        // Visit object and value
        this.visitNode(node.object);
        this.visitNode(node.value);
      }
      
      // Check for class usage in 'new' expressions
      if (node.type === 'new' && node.className) {
        if (node.className.type === 'variable' && 
            node.className.name && node.className.name.lexeme === this.symbolName) {
          this.addReference(node.className.name);
        }
        // Visit arguments
        if (Array.isArray(node.arguments)) {
          for (const arg of node.arguments) {
            this.visitNode(arg);
          }
        }
      }
      
      // Visit all other properties that might contain AST nodes
      for (const key in node) {
        const value = node[key];
        
        // Skip the properties we've already handled
        if (['name', 'callee', 'object', 'value', 'className'].includes(key)) {
          continue;
        }
        
        if (Array.isArray(value)) {
          // Visit arrays of nodes
          for (const item of value) {
            this.visitNode(item);
          }
        } else if (value && typeof value === 'object') {
          // Visit nested objects if they might be AST nodes
          this.visitNode(value);
        }
      }
    } catch (error) {
      console.error(`Error visiting node: ${error}`);
    }
  }
  
  /**
   * Generate a unique ID for a node to prevent infinite recursion
   */
  private getNodeId(node: any): string {
    if (!node) return 'null';
    
    try {
      if (node.token) {
        return `${node.type}_${node.token.line}_${node.token.column}`;
      }
      if (node.name && typeof node.name === 'object') {
        return `${node.type}_${node.name.lexeme}_${node.name.line}_${node.name.column}`;
      }
      return `${node.type}_${Math.random()}`;
    } catch {
      return `unknown_${Math.random()}`;
    }
  }
  
  // Add this method to normalize URIs
  private normalizeUri(uri: string): string {
    if (!uri.startsWith('file://')) {
      // Handle Windows paths
      if (/^[a-zA-Z]:\\/.test(uri)) {
        // Replace backslashes with forward slashes and add file:///
        return 'file:///' + uri.replace(/\\/g, '/');
      } else {
        // For non-Windows paths
        return 'file://' + uri;
      }
    }
    return uri;
  }
  
  // Update addReference to use normalized URIs
  private addReference(token: any): void {
    if (!token || typeof token !== 'object' || !token.line) {
      console.log('Invalid token for reference:', token);
      return;
    }
    
    // Format URI correctly for VS Code
    let uri = this.uri;
    
    // Handle Windows paths with proper encoding
    if (!uri.startsWith('file:///') && /^[a-zA-Z]:\\/.test(uri)) {
      // Replace backslashes with forward slashes
      uri = uri.replace(/\\/g, '/');
      
      // Remove the colon after drive letter and encode properly
      const driveLetter = uri.charAt(0);
      uri = `file:///${driveLetter}:${uri.substring(2)}`;
    }
    
    const reference = {
      uri: uri,
      range: {
        start: { line: token.line - 1, character: token.column || 0 },
        end: { line: token.line - 1, character: (token.column || 0) + token.lexeme.length }
      }
    };
    
    // Avoid duplicates
    const isDuplicate = this.references.some(ref => 
      ref.range.start.line === reference.range.start.line && 
      ref.range.start.character === reference.range.start.character
    );
    
    if (!isDuplicate) {
      this.references.push(reference);
    }
  }
}