import { Token, TokenType } from './types';

export class Lexer {
  private source: string;
  private tokens: Token[] = [];
  private start = 0;
  private current = 0;
  private line = 1;
  private column = 0;
  
  private keywords: Map<string, TokenType> = new Map([
    // Control flow
    ["if", TokenType.IF],
    ["else", TokenType.ELSE],
    ["while", TokenType.WHILE],
    ["for", TokenType.FOR],
    ["foreach", TokenType.FOREACH],
    ["break", TokenType.BREAK],
    ["continue", TokenType.CONTINUE],
    ["return", TokenType.RETURN],
    ["switch", TokenType.SWITCH],
    ["case", TokenType.CASE],
    ["default", TokenType.DEFAULT],
    
    // Declarations
    ["var", TokenType.VAR],
    ["const", TokenType.CONST],
    ["auto", TokenType.AUTO],
    ["function", TokenType.FUNCTION],
    ["def", TokenType.DEF],
    ["global", TokenType.GLOBAL],
    ["attr", TokenType.ATTR],
    
    // OOP
    ["class", TokenType.CLASS],
    ["this", TokenType.THIS],
    ["super", TokenType.SUPER],
    ["new", TokenType.NEW],
    ["override", TokenType.OVERRIDE],
    
    // Exception handling
    ["try", TokenType.TRY],
    ["catch", TokenType.CATCH],
    ["finally", TokenType.FINALLY],
    ["throw", TokenType.THROW],
    
    // Logical operators
    ["and", TokenType.AND],
    ["or", TokenType.OR],
    
    // Literal values
    ["true", TokenType.TRUE],
    ["false", TokenType.FALSE],
    ["null", TokenType.NULL],
    ["nan", TokenType.NAN],
    ["infinity", TokenType.INFINITY],
    
    // Module system
    ["import", TokenType.IMPORT],
    ["eval", TokenType.EVAL],
  ]);

  constructor(source: string) {
    this.source = source;
  }

  /**
   * Scans the entire source and returns all tokens
   */
  scanTokens(): Token[] {
    while (!this.isAtEnd()) {
      // We are at the beginning of the next lexeme.
      this.start = this.current;
      this.scanToken();
    }

    this.tokens.push({
      type: TokenType.EOF,
      lexeme: "",
      literal: null,
      line: this.line,
      column: this.column
    });
    
    return this.tokens;
  }

  /**
   * Scans a single token from the source
   */
  private scanToken(): void {
    const c = this.advance();
    
    switch (c) {
      // Single-character tokens
      case '(': this.addToken(TokenType.LEFT_PAREN); break;
      case ')': this.addToken(TokenType.RIGHT_PAREN); break;
      case '{': this.addToken(TokenType.LEFT_BRACE); break;
      case '}': this.addToken(TokenType.RIGHT_BRACE); break;
      case '[': this.addToken(TokenType.LEFT_BRACKET); break;
      case ']': this.addToken(TokenType.RIGHT_BRACKET); break;
      case ',': this.addToken(TokenType.COMMA); break;
      case '.': this.addToken(TokenType.DOT); break;
      case ';': this.addToken(TokenType.SEMICOLON); break;
      case ':': this.addToken(TokenType.COLON); break;

      // Operators that could be compound
      case '+':
        if (this.match('+')) {
          this.addToken(TokenType.PLUS_PLUS);
        } else if (this.match('=')) {
          this.addToken(TokenType.PLUS_EQUAL);
        } else {
          this.addToken(TokenType.PLUS);
        }
        break;
      case '-':
        if (this.match('-')) {
          this.addToken(TokenType.MINUS_MINUS);
        } else if (this.match('=')) {
          this.addToken(TokenType.MINUS_EQUAL);
        } else {
          this.addToken(TokenType.MINUS);
        }
        break;
      case '*':
        this.addToken(this.match('=') ? TokenType.STAR_EQUAL : TokenType.STAR);
        break;
      case '/':
        if (this.match('/')) {
          // A comment goes until the end of the line
          while (this.peek() !== '\n' && !this.isAtEnd()) this.advance();
        } else if (this.match('*')) {
          this.blockComment();
        } else if (this.match('=')) {
          this.addToken(TokenType.SLASH_EQUAL);
        } else {
          this.addToken(TokenType.SLASH);
        }
        break;
      case '%':
        this.addToken(this.match('=') ? TokenType.PERCENT_EQUAL : TokenType.PERCENT);
        break;

      // Comparison operators
      case '!':
        if (this.match('=')) {
          if (this.match('=')) {
            this.addToken(TokenType.BANG_EQUAL_EQUAL);
          } else {
            this.addToken(TokenType.BANG_EQUAL);
          }
        } else {
          this.addToken(TokenType.BANG);
        }
        break;
      case '=':
        if (this.match('=')) {
          if (this.match('=')) {
            this.addToken(TokenType.EQUAL_EQUAL_EQUAL);
          } else {
            this.addToken(TokenType.EQUAL_EQUAL);
          }
        } else {
          this.addToken(TokenType.EQUAL);
        }
        break;
      case '<':
        this.addToken(this.match('=') ? TokenType.LESS_EQUAL : TokenType.LESS);
        break;
      case '>':
        this.addToken(this.match('=') ? TokenType.GREATER_EQUAL : TokenType.GREATER);
        break;

      // Whitespace
      case ' ':
      case '\r':
      case '\t':
        // Ignore whitespace
        break;
      case '\n':
        this.line++;
        this.column = 0; // Reset column on new line
        break;

      // String literals
      case '"': this.string(); break;
      case '\'': this.charString(); break;
      case '&': 
        if (this.match('&')) {
          this.addToken(TokenType.AMPERSAND_AMPERSAND);
        } else {
          this.addToken(TokenType.AMPERSAND);
        }
        break;
        
      case '|':
        if (this.match('|')) {
          this.addToken(TokenType.PIPE_PIPE);
        } else {
          this.addToken(TokenType.PIPE);
        }
        break;

      default:
        if (this.isDigit(c)) {
          this.number();
        } else if (this.isAlpha(c)) {
          this.identifier();
        } else {
          console.error(`Unexpected character '${c}' at line ${this.line}, column ${this.column}`);
        }
        break;
    }
  }

  /**
   * Handle multiline block comments
   */
  private blockComment(): void {
    let nesting = 1;
    
    while (nesting > 0 && !this.isAtEnd()) {
      if (this.peek() === '/' && this.peekNext() === '*') {
        this.advance(); // Skip the /
        this.advance(); // Skip the *
        nesting++;
      } else if (this.peek() === '*' && this.peekNext() === '/') {
        this.advance(); // Skip the *
        this.advance(); // Skip the /
        nesting--;
      } else {
        if (this.peek() === '\n') {
          this.line++;
          this.column = 0;
        }
        this.advance();
      }
    }
    
    if (nesting > 0) {
      console.error(`Unterminated block comment at line ${this.line}`);
    }
  }

  /**
   * Handle identifiers and keywords
   */
  private identifier(): void {
    while (this.isAlphaNumeric(this.peek())) this.advance();

    const text = this.source.substring(this.start, this.current);
    
    // Look up keyword, default to IDENTIFIER if not found
    const type = this.keywords.get(text) || TokenType.IDENTIFIER;
    this.addToken(type);
  }

  /**
   * Handle numeric literals
   */
  private number(): void {
    // Integer part
    while (this.isDigit(this.peek())) this.advance();

    // Fractional part
    if (this.peek() === '.' && this.isDigit(this.peekNext())) {
      // Consume the '.'
      this.advance();

      // Fraction part
      while (this.isDigit(this.peek())) this.advance();
    }
    
    // Scientific notation (1e10, 1.5e-5, etc.)
    if ((this.peek() === 'e' || this.peek() === 'E') && 
        (this.isDigit(this.peekNext()) || 
        ((this.peekNext() === '+' || this.peekNext() === '-') && 
         this.isDigit(this.peekNextNext())))) {
      
      this.advance(); // Consume 'e' or 'E'
      
      if (this.peek() === '+' || this.peek() === '-') {
        this.advance(); // Consume sign
      }
      
      while (this.isDigit(this.peek())) this.advance();
    }

    // Hexadecimal numbers (0xABC)
    if ((this.current - this.start >= 2) && 
        (this.source.substring(this.start, this.start + 2) === '0x' || 
         this.source.substring(this.start, this.start + 2) === '0X')) {
      
      while (this.isHexDigit(this.peek())) this.advance();
    }

    const value = parseFloat(this.source.substring(this.start, this.current));
    this.addToken(TokenType.NUMBER, value);
  }

  /**
   * Handle double-quoted string literals
   */
  private string(): void {
    while (this.peek() !== '"' && !this.isAtEnd()) {
      if (this.peek() === '\n') {
        this.line++;
        this.column = 0;
      } else if (this.peek() === '\\' && this.peekNext() === '"') {
        // Handle escaped quotes
        this.advance(); // Skip the backslash
      }
      this.advance();
    }

    if (this.isAtEnd()) {
      console.error(`Unterminated string at line ${this.line}, column ${this.column}`);
      return;
    }

    // The closing "
    this.advance();

    // Trim the surrounding quotes
    const value = this.source.substring(this.start + 1, this.current - 1);
    this.addToken(TokenType.STRING, this.processStringEscapes(value));
  }

  /**
   * Handle single-quoted string literals
   */
  private charString(): void {
    while (this.peek() !== '\'' && !this.isAtEnd()) {
      if (this.peek() === '\n') {
        this.line++;
        this.column = 0;
      } else if (this.peek() === '\\' && this.peekNext() === '\'') {
        // Handle escaped single quotes
        this.advance(); // Skip the backslash
      }
      this.advance();
    }

    if (this.isAtEnd()) {
      console.error(`Unterminated character string at line ${this.line}, column ${this.column}`);
      return;
    }

    // The closing '
    this.advance();

    // Trim the surrounding quotes
    const value = this.source.substring(this.start + 1, this.current - 1);
    this.addToken(TokenType.STRING, this.processStringEscapes(value));
  }

  /**
   * Process escape sequences in string literals
   */
  private processStringEscapes(str: string): string {
    return str.replace(/\\([\\'"nrtbf])/g, (match, escape) => {
      switch (escape) {
        case '\\': return '\\';
        case '\'': return '\'';
        case '"': return '"';
        case 'n': return '\n';
        case 'r': return '\r';
        case 't': return '\t';
        case 'b': return '\b';
        case 'f': return '\f';
        default: return match;
      }
    });
  }

  /**
   * Match the current character against expected
   */
  private match(expected: string): boolean {
    if (this.isAtEnd() || this.source.charAt(this.current) !== expected) {
      return false;
    }

    this.current++;
    this.column++;
    return true;
  }

  /**
   * Look at the current character without advancing
   */
  private peek(): string {
    if (this.isAtEnd()) return '\0';
    return this.source.charAt(this.current);
  }

  /**
   * Look at the next character without advancing
   */
  private peekNext(): string {
    if (this.current + 1 >= this.source.length) return '\0';
    return this.source.charAt(this.current + 1);
  }

  /**
   * Look at the character after the next one
   */
  private peekNextNext(): string {
    if (this.current + 2 >= this.source.length) return '\0';
    return this.source.charAt(this.current + 2);
  }

  /**
   * Check if a character is alphabetic or underscore
   */
  private isAlpha(c: string): boolean {
    return (c >= 'a' && c <= 'z') ||
           (c >= 'A' && c <= 'Z') ||
            c === '_';
  }

  /**
   * Check if a character is alphanumeric or underscore
   */
  private isAlphaNumeric(c: string): boolean {
    return this.isAlpha(c) || this.isDigit(c);
  }

  /**
   * Check if a character is a digit
   */
  private isDigit(c: string): boolean {
    return c >= '0' && c <= '9';
  }

  /**
   * Check if a character is a hex digit
   */
  private isHexDigit(c: string): boolean {
    return this.isDigit(c) || 
           (c >= 'a' && c <= 'f') ||
           (c >= 'A' && c <= 'F');
  }

  /**
   * Check if we've reached the end of the source
   */
  private isAtEnd(): boolean {
    return this.current >= this.source.length;
  }

  /**
   * Advance to the next character
   */
  private advance(): string {
    this.column++;
    return this.source.charAt(this.current++);
  }

  /**
   * Add a token to the tokens list
   */
  private addToken(type: TokenType, literal: any = null): void {
    const text = this.source.substring(this.start, this.current);
    this.tokens.push({
      type,
      lexeme: text,
      literal,
      line: this.line,
      column: this.start
    });
  }
}