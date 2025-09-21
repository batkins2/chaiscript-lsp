import * as path from 'path';
import * as vscode from 'vscode';
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node';
import { GraphVisualizer } from './graphVisualizer';

let client: LanguageClient;
let graphVisualizer: GraphVisualizer;

export function activate(context: vscode.ExtensionContext) {
  // Create output channel for logging
  const outputChannel = vscode.window.createOutputChannel('ChaiScript Language Server');
  outputChannel.appendLine('ChaiScript Language Server is starting...');
  
  // Initialize graph visualizer
  graphVisualizer = new GraphVisualizer(context);
  
  // Server options
  const serverModule = context.asAbsolutePath('out/server/index.js');
  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: { module: serverModule, transport: TransportKind.ipc }
  };

  // Client options
  const clientOptions: LanguageClientOptions = {
    // Register the server for ChaiScript documents
    documentSelector: [{ scheme: 'file', language: 'chaiscript' }],
    synchronize: {
      // Notify the server about file changes to .chai files
      fileEvents: vscode.workspace.createFileSystemWatcher('**/*.chai')
    },
    outputChannel: outputChannel
  };

  outputChannel.appendLine('Creating language client...');
  
  // Create and start the client
  client = new LanguageClient(
    'chaiscriptLanguageServer',
    'ChaiScript Language Server',
    serverOptions,
    clientOptions
  );

  // Helper function to execute server command and get result
  async function executeServerCommand(command: string, args: any[]): Promise<any> {
    await client.onReady();
    return await client.sendRequest('workspace/executeCommand', {
      command: command,
      arguments: args
    });
  }

  // Built-in visualizer commands
  const showCallGraphBuiltin = vscode.commands.registerCommand(
    'chaiscript.showCallGraphBuiltin',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor');
        return;
      }

      try {
        const uriString = editor.document.uri.toString();
        const result = await executeServerCommand('crabviz.showCallGraph', [uriString]);

        if (result && result.success) {
          graphVisualizer.showGraph(result, 'ChaiScript Call Graph');
          vscode.window.showInformationMessage('Call graph displayed in built-in viewer');
        } else {
          vscode.window.showErrorMessage('Failed to generate call graph');
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error: ${error}`);
      }
    }
  );

  const showReferencesBuiltin = vscode.commands.registerCommand(
    'chaiscript.showReferencesBuiltin',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor');
        return;
      }

      try {
        const position = editor.selection.active;
        const uriString = editor.document.uri.toString();
        const result = await executeServerCommand('crabviz.showReferences', [uriString, position.line, position.character]);

        if (result && result.success) {
          graphVisualizer.showGraph(result, 'ChaiScript References');
          vscode.window.showInformationMessage('References displayed in built-in viewer');
        } else {
          vscode.window.showErrorMessage('Failed to find references');
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error: ${error}`);
      }
    }
  );

  const showSymbolsBuiltin = vscode.commands.registerCommand(
    'chaiscript.showSymbolsBuiltin',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor');
        return;
      }

      try {
        const uriString = editor.document.uri.toString();
        const result = await executeServerCommand('crabviz.showSymbols', [uriString]);

        if (result && result.success) {
          graphVisualizer.showGraph(result, 'ChaiScript Symbols');
          vscode.window.showInformationMessage('Symbols displayed in built-in viewer');
        } else {
          vscode.window.showErrorMessage('Failed to get symbols');
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error: ${error}`);
      }
    }
  );

  const exportGraph = vscode.commands.registerCommand(
    'chaiscript.exportGraph',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor');
        return;
      }

      try {
        const formats = ['JSON', 'GraphML', 'DOT', 'Cytoscape'];
        const selectedFormat = await vscode.window.showQuickPick(formats, {
          placeHolder: 'Select export format'
        });

        if (!selectedFormat) return;

        const uriString = editor.document.uri.toString();
        const result = await executeServerCommand('crabviz.exportGraph', [uriString, selectedFormat.toLowerCase()]);

        if (result && result.success) {
          const fileName = result.data.fileName;
          const content = result.data.content;
          
          const saveUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(fileName),
            filters: {
              [selectedFormat]: [selectedFormat.toLowerCase()]
            }
          });

          if (saveUri) {
            await vscode.workspace.fs.writeFile(saveUri, Buffer.from(content, 'utf8'));
            vscode.window.showInformationMessage(`Graph exported to ${saveUri.fsPath}`);
          }
        } else {
          vscode.window.showErrorMessage('Failed to export graph');
        }
      } catch (error) {
        vscode.window.showErrorMessage(`Error: ${error}`);
      }
    }
  );

  // Crabviz fallback commands (for compatibility)
  const showCallGraphInCrabviz = vscode.commands.registerCommand(
    'chaiscript.showCallGraphInCrabviz',
    async () => {
      // Try Crabviz first, fallback to built-in
      try {
        await vscode.commands.executeCommand('crabviz.displayGraph');
      } catch {
        await vscode.commands.executeCommand('chaiscript.showCallGraphBuiltin');
      }
    }
  );

  const showReferencesInCrabviz = vscode.commands.registerCommand(
    'chaiscript.showReferencesInCrabviz',
    async () => {
      // Try Crabviz first, fallback to built-in
      try {
        await vscode.commands.executeCommand('crabviz.displayGraph');
      } catch {
        await vscode.commands.executeCommand('chaiscript.showReferencesBuiltin');
      }
    }
  );

  const showSymbolsInCrabviz = vscode.commands.registerCommand(
    'chaiscript.showSymbolsInCrabviz',
    async () => {
      // Try Crabviz first, fallback to built-in
      try {
        await vscode.commands.executeCommand('crabviz.displayGraph');
      } catch {
        await vscode.commands.executeCommand('chaiscript.showSymbolsBuiltin');
      }
    }
  );

  context.subscriptions.push(
    showCallGraphBuiltin,
    showReferencesBuiltin,
    showSymbolsBuiltin,
    exportGraph,
    showCallGraphInCrabviz,
    showReferencesInCrabviz,
    showSymbolsInCrabviz
  );

  // Listen for notifications from the language server
  client.onReady().then(() => {
    outputChannel.appendLine('Language client is ready');
    
    client.onNotification('crabviz/displayGraph', async (params) => {
      outputChannel.appendLine(`Received graph display request: ${JSON.stringify(params)}`);
      graphVisualizer.showGraph(params, `ChaiScript ${params.type || 'Graph'}`);
    });
  });

  outputChannel.appendLine('Starting language client...');
  
  // Start the client. This will also launch the server
  context.subscriptions.push(
    client.start()
  );
  
  outputChannel.appendLine('ChaiScript Language Server started');
}

export function deactivate(): Thenable<void> | undefined {
  if (!client) {
    return undefined;
  }
  return client.stop();
}