/**
 * Symbol kinds aligned with LSP SymbolKind values
 * for better integration with the language server protocol
 */
export enum SymbolKind {
  File = 1,
  Module = 2,
  Namespace = 3,
  Package = 4,
  Class = 5,
  Method = 6,
  Property = 7,
  Field = 8,
  Constructor = 9,
  Enum = 10,
  Interface = 11,
  Function = 12,
  Variable = 13,
  Constant = 14,
  String = 15,
  Number = 16,
  Boolean = 17,
  Array = 18,
  Object = 19,
  Key = 20,
  Null = 21,
  EnumMember = 22,
  Struct = 23,
  Event = 24,
  Operator = 25,
  TypeParameter = 26,
  Parameter = 27, // Custom addition for function parameters
}

/**
 * Position in a document
 */
export interface Position {
  line: number;
  character: number;
}

/**
 * Range in a document
 */
export interface Range {
  start: Position;
  end: Position;
}

/**
 * Location of a symbol in a document
 */
export interface SymbolLocation {
  uri: string;
  range: Range;
}

/**
 * Symbol definition with type information
 */
export interface Symbol {
  name: string;
  kind: SymbolKind;
  location: SymbolLocation;
  selectionRange?: { // Add this property
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  containerName?: string;
  type?: string;
  documentation?: string;
  children?: Symbol[];
  parameters?: ParameterInfo[];
  returnType?: string;
}

/**
 * Information about function parameters
 */
export interface ParameterInfo {
  name: string;
  type?: string;
  defaultValue?: string;
}

/**
 * A scope containing symbols with lookup capabilities
 */
export class Scope {
  private symbols: Map<string, Symbol> = new Map();
  private parent: Scope | null;
  private children: Scope[] = [];
  private name?: string;
  private kind?: SymbolKind;
  private owner?: Symbol;
  
  /**
   * Create a new scope
   * @param parent Parent scope or null for global scope
   * @param name Optional name for this scope
   * @param kind Optional kind of this scope (class, function, etc)
   */
  constructor(parent: Scope | null = null, name?: string, kind?: SymbolKind) {
    this.parent = parent;
    this.name = name;
    this.kind = kind;
    
    if (parent) {
      parent.children.push(this);
    }
  }

  /**
   * Define a symbol in this scope
   * @param symbol The symbol to define
   * @returns The defined symbol
   */
  define(symbol: Symbol): Symbol {
    // Check for redefinition and handle appropriately
    if (this.symbols.has(symbol.name)) {
      // In ChaiScript, we might want to allow overloading of functions
      const existing = this.symbols.get(symbol.name)!;
      
      if (existing.kind === SymbolKind.Function && symbol.kind === SymbolKind.Function) {
        // Handle function overloading - could implement signature checking
        console.warn(`Overloaded function: ${symbol.name}`);
      } else {
        // For non-functions, we might want to log a redefinition warning
        console.warn(`Redefined symbol: ${symbol.name}`);
      }
    }
    
    this.symbols.set(symbol.name, symbol);
    
    // If this scope has an owner, add the symbol as a child to it
    if (this.owner) {
      if (!this.owner.children) {
        this.owner.children = [];
      }
      this.owner.children.push(symbol);
    }
    
    return symbol;
  }

  /**
   * Resolve a symbol by name in this scope or parent scopes
   * @param name The symbol name to resolve
   * @returns The symbol if found, null otherwise
   */
  resolve(name: string): Symbol | null {
    // Look in current scope
    if (this.symbols.has(name)) {
      return this.symbols.get(name)!;
    }
    
    // Look in parent scope
    if (this.parent !== null) {
      return this.parent.resolve(name);
    }
    
    // Symbol not found
    return null;
  }

  /**
   * Get all symbols defined in this scope (not including parent scopes)
   */
  getLocalSymbols(): Symbol[] {
    return Array.from(this.symbols.values());
  }

  /**
   * Get all symbols accessible from this scope (including parent scopes)
   */
  getAllAccessibleSymbols(): Symbol[] {
    const result: Symbol[] = [...this.getLocalSymbols()];
    
    if (this.parent) {
      result.push(...this.parent.getAllAccessibleSymbols());
    }
    
    return result;
  }

  /**
   * Get all symbols in this scope and all child scopes
   */
  getAllSymbols(): Symbol[] {
    const result: Symbol[] = [...this.getLocalSymbols()];
    
    for (const childScope of this.children) {
      result.push(...childScope.getAllSymbols());
    }
    
    return result;
  }

  /**
   * Create a child scope
   * @param name Optional name for the child scope
   * @param kind Optional kind for the child scope
   * @returns The created child scope
   */
  createChildScope(name?: string, kind?: SymbolKind): Scope {
    return new Scope(this, name, kind);
  }

  /**
   * Set the owner symbol for this scope
   * @param symbol The symbol that owns this scope (e.g., a function or class)
   */
  setOwner(symbol: Symbol): void {
    this.owner = symbol;
  }

  /**
   * Check if a symbol with the given name exists in this scope
   * @param name The symbol name to check
   * @param localOnly Whether to check only in this scope (not parent scopes)
   */
  exists(name: string, localOnly: boolean = false): boolean {
    if (this.symbols.has(name)) {
      return true;
    }
    
    if (localOnly || this.parent === null) {
      return false;
    }
    
    return this.parent.exists(name);
  }

  /**
   * Get the name of this scope, if any
   */
  getName(): string | undefined {
    return this.name;
  }

  /**
   * Get the kind of this scope, if any
   */
  getKind(): SymbolKind | undefined {
    return this.kind;
  }

  /**
   * Get the parent scope
   */
  getParent(): Scope | null {
    return this.parent;
  }

  /**
   * Get the owner symbol
   */
  getOwner(): Symbol | undefined {
    return this.owner;
  }
  
  /**
   * Get all child scopes
   */
  getChildScopes(): Scope[] {
    return this.children;
  }
}

/**
 * Create a global scope
 */
export function createGlobalScope(): Scope {
  return new Scope(null, "global", SymbolKind.File);
}

/**
 * Create a symbol with proper defaults
 */
export function createSymbol(name: string, kind: SymbolKind, location: SymbolLocation, options?: Partial<Symbol>): Symbol {
  return {
    name,
    kind,
    location,
    ...options
  };
}

/**
 * Helper function to create a function symbol
 */
export function createFunctionSymbol(name: string, location: SymbolLocation, parameters: ParameterInfo[] = [], returnType?: string, options?: Partial<Symbol>): Symbol {
  return createSymbol(name, SymbolKind.Function, location, {
    parameters,
    returnType,
    ...options
  });
}

/**
 * Create a method symbol
 */
export function createMethodSymbol(
  name: string,
  location: SymbolLocation,
  options: { documentation?: string } = {}
): Symbol {
  return {
    name,
    kind: SymbolKind.Method,
    location,
    children: [],
    ...options
  };
}

/**
 * Helper function to create a variable symbol
 */
export function createVariableSymbol(name: string, location: SymbolLocation, type?: string, options?: Partial<Symbol>): Symbol {
  return createSymbol(name, SymbolKind.Variable, location, {
    type,
    ...options
  });
}

/**
 * Helper function to create a class symbol
 */
export function createClassSymbol(name: string, location: SymbolLocation, options: { documentation?: string } = {}): Symbol {
  return {
    name,
    kind: SymbolKind.Class,
    location,
    selectionRange: location.range, // Default to the same as location range
    children: [],
    ...options
  };
}