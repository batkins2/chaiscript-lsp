import * as vscode from 'vscode';
import * as path from 'path';

export class GraphVisualizer {
  private static readonly viewType = 'chaiscriptGraphViewer';
  private panel: vscode.WebviewPanel | undefined;

  constructor(private context: vscode.ExtensionContext) {}

  public showGraph(data: any, title: string) {
    const columnToShowIn = vscode.ViewColumn.Two;

    if (this.panel) {
      // If we already have a panel, show it in the target column
      this.panel.reveal(columnToShowIn);
    } else {
      // Otherwise, create a new panel
      this.panel = vscode.window.createWebviewPanel(
        GraphVisualizer.viewType,
        title,
        columnToShowIn,
        {
          enableScripts: true,
          localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionPath, 'media'))],
          retainContextWhenHidden: true
        }
      );

      // Reset when the current panel is closed
      this.panel.onDidDispose(() => {
        this.panel = undefined;
      }, null, this.context.subscriptions);
    }

    // Set the webview's content
    this.panel.webview.html = this.getWebviewContent(data, title);
    this.panel.title = title;
  }

  private getWebviewContent(data: any, title: string): string {
    const graphData = this.processGraphData(data);
    
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
    <title>${title}</title>
    <style>
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            margin: 0;
            padding: 20px;
            background-color: var(--vscode-editor-background);
            color: var(--vscode-editor-foreground);
        }
        .container {
            max-width: 100%;
            margin: 0 auto;
        }
        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            padding: 15px;
            background-color: var(--vscode-editor-inactiveSelectionBackground);
            border-radius: 5px;
        }
        .stats {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
            gap: 10px;
            margin-bottom: 20px;
        }
        .stat-item {
            padding: 10px;
            background-color: var(--vscode-input-background);
            border: 1px solid var(--vscode-input-border);
            border-radius: 3px;
            text-align: center;
        }
        .stat-value {
            font-size: 24px;
            font-weight: bold;
            color: var(--vscode-textLink-foreground);
        }
        .stat-label {
            font-size: 12px;
            opacity: 0.8;
        }
        #graph-container {
            width: 100%;
            height: 600px;
            border: 1px solid var(--vscode-input-border);
            border-radius: 5px;
            background-color: var(--vscode-editor-background);
            position: relative;
            overflow: hidden;
        }
        .controls {
            margin-bottom: 20px;
            display: flex;
            gap: 10px;
            flex-wrap: wrap;
        }
        .btn {
            padding: 8px 16px;
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            border-radius: 3px;
            cursor: pointer;
            font-size: 12px;
        }
        .btn:hover {
            background-color: var(--vscode-button-hoverBackground);
        }
        .node {
            cursor: pointer;
            stroke-width: 2;
            stroke: #fff;
        }
        .node:hover {
            stroke-width: 3;
        }
        .link {
            stroke: var(--vscode-textLink-foreground);
            stroke-opacity: 0.6;
            stroke-width: 1.5;
        }
        .node-label {
            font-family: monospace;
            font-size: 11px;
            fill: var(--vscode-editor-foreground);
            text-anchor: middle;
            pointer-events: none;
        }
        .tooltip {
            position: absolute;
            text-align: left;
            padding: 8px;
            background: var(--vscode-editorHoverWidget-background);
            border: 1px solid var(--vscode-editorHoverWidget-border);
            border-radius: 3px;
            pointer-events: none;
            opacity: 0;
            font-size: 12px;
            z-index: 1000;
        }
        .legend {
            margin-top: 20px;
            padding: 15px;
            background-color: var(--vscode-editor-inactiveSelectionBackground);
            border-radius: 5px;
        }
        .legend-item {
            display: inline-flex;
            align-items: center;
            margin-right: 20px;
            margin-bottom: 5px;
        }
        .legend-color {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            margin-right: 5px;
        }
        .no-data {
            text-align: center;
            padding: 50px;
            color: var(--vscode-descriptionForeground);
        }
        .error-message {
            color: var(--vscode-errorForeground);
            background-color: var(--vscode-inputValidation-errorBackground);
            border: 1px solid var(--vscode-inputValidation-errorBorder);
            padding: 10px;
            border-radius: 3px;
            margin-bottom: 20px;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>${title}</h1>
            <div>
                <span>File: ${graphData.fileName || 'Unknown'}</span>
            </div>
        </div>

        <div class="stats">
            <div class="stat-item">
                <div class="stat-value">${graphData.nodeCount}</div>
                <div class="stat-label">Nodes</div>
            </div>
            <div class="stat-item">
                <div class="stat-value">${graphData.edgeCount}</div>
                <div class="stat-label">Edges</div>
            </div>
            <div class="stat-item">
                <div class="stat-value">${graphData.type}</div>
                <div class="stat-label">Graph Type</div>
            </div>
            <div class="stat-item">
                <div class="stat-value">${graphData.complexity}</div>
                <div class="stat-label">Avg Complexity</div>
            </div>
        </div>

        <div class="controls">
            <button class="btn" onclick="resetView()">Reset View</button>
            <button class="btn" onclick="fitToScreen()">Fit to Screen</button>
            <button class="btn" onclick="toggleLabels()">Toggle Labels</button>
            <button class="btn" onclick="exportData()">Export Data</button>
            <button class="btn" onclick="refreshGraph()">Refresh</button>
        </div>

        <div id="graph-container"></div>

        <div class="legend">
            <h3>Legend</h3>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #3498db;"></div>
                <span>Functions</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #e74c3c;"></div>
                <span>Classes</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #2ecc71;"></div>
                <span>Variables</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #f39c12;"></div>
                <span>References</span>
            </div>
        </div>
    </div>

    <div class="tooltip" id="tooltip"></div>

    <script>
        console.log('Initializing ChaiScript Graph Visualizer...');
        
        const graphData = ${JSON.stringify(graphData)};
        console.log('Graph data:', graphData);
        
        let simulation;
        let svg;
        let g;
        let showLabels = true;
        let nodes = [];
        let links = [];

        function initializeGraph() {
            const container = document.getElementById('graph-container');
            if (!container) {
                console.error('Graph container not found');
                return;
            }

            const width = container.clientWidth;
            const height = container.clientHeight;

            console.log('Container dimensions:', width, 'x', height);

            // Clear any existing content
            container.innerHTML = '';

            // Check if we have data
            if (!graphData.nodes || graphData.nodes.length === 0) {
                container.innerHTML = '<div class="no-data">No graph data available.<br/>Try opening a ChaiScript file and using the language server commands.</div>';
                return;
            }

            // Create SVG using vanilla JavaScript instead of D3
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('width', width);
            svg.setAttribute('height', height);
            svg.style.background = 'var(--vscode-editor-background)';
            container.appendChild(svg);

            // Create a simple force-directed layout without D3
            createSimpleLayout(width, height);
        }

        function createSimpleLayout(width, height) {
            nodes = graphData.nodes.map(node => ({
                ...node,
                x: Math.random() * width,
                y: Math.random() * height,
                vx: 0,
                vy: 0
            }));

            links = graphData.links.map(link => ({
                ...link,
                source: nodes.find(n => n.id === link.source),
                target: nodes.find(n => n.id === link.target)
            })).filter(link => link.source && link.target);

            renderGraph();
            startSimulation();
        }

        function renderGraph() {
            // Clear SVG
            svg.innerHTML = '';

            // Add links
            links.forEach(link => {
                const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                line.setAttribute('class', 'link');
                line.setAttribute('x1', link.source.x);
                line.setAttribute('y1', link.source.y);
                line.setAttribute('x2', link.target.x);
                line.setAttribute('y2', link.target.y);
                line.setAttribute('stroke', '#007acc');
                line.setAttribute('stroke-opacity', '0.6');
                line.setAttribute('stroke-width', '1.5');
                svg.appendChild(line);
            });

            // Add nodes
            nodes.forEach(node => {
                const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                circle.setAttribute('class', 'node');
                circle.setAttribute('cx', node.x);
                circle.setAttribute('cy', node.y);
                circle.setAttribute('r', Math.max(8, Math.min(20, (node.complexity || 1) * 3)));
                circle.setAttribute('fill', getNodeColor(node.type));
                circle.setAttribute('stroke', '#fff');
                circle.setAttribute('stroke-width', '2');
                circle.style.cursor = 'pointer';
                
                // Add event listeners
                circle.addEventListener('mouseenter', (e) => showTooltip(e, node));
                circle.addEventListener('mouseleave', hideTooltip);
                circle.addEventListener('click', () => nodeClicked(node));
                
                // Add drag functionality
                let isDragging = false;
                let startX, startY;
                
                circle.addEventListener('mousedown', (e) => {
                    isDragging = true;
                    startX = e.clientX - node.x;
                    startY = e.clientY - node.y;
                });
                
                document.addEventListener('mousemove', (e) => {
                    if (isDragging) {
                        node.x = e.clientX - startX;
                        node.y = e.clientY - startY;
                        renderGraph();
                    }
                });
                
                document.addEventListener('mouseup', () => {
                    isDragging = false;
                });
                
                svg.appendChild(circle);
            });

            // Add labels if enabled
            if (showLabels) {
                nodes.forEach(node => {
                    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                    text.setAttribute('class', 'node-label');
                    text.setAttribute('x', node.x);
                    text.setAttribute('y', node.y + 4);
                    text.setAttribute('text-anchor', 'middle');
                    text.setAttribute('font-family', 'monospace');
                    text.setAttribute('font-size', '11px');
                    text.setAttribute('fill', 'var(--vscode-editor-foreground)');
                    text.setAttribute('pointer-events', 'none');
                    text.textContent = node.name;
                    svg.appendChild(text);
                });
            }
        }

        function startSimulation() {
            // Simple physics simulation
            const simulation = setInterval(() => {
                // Apply forces
                nodes.forEach(node => {
                    // Center force
                    const centerX = svg.clientWidth / 2;
                    const centerY = svg.clientHeight / 2;
                    node.vx += (centerX - node.x) * 0.001;
                    node.vy += (centerY - node.y) * 0.001;

                    // Repulsion between nodes
                    nodes.forEach(other => {
                        if (node !== other) {
                            const dx = node.x - other.x;
                            const dy = node.y - other.y;
                            const distance = Math.sqrt(dx * dx + dy * dy);
                            if (distance > 0) {
                                const force = 100 / (distance * distance);
                                node.vx += dx / distance * force;
                                node.vy += dy / distance * force;
                            }
                        }
                    });

                    // Attraction along links
                    links.forEach(link => {
                        if (link.source === node) {
                            const dx = link.target.x - node.x;
                            const dy = link.target.y - node.y;
                            node.vx += dx * 0.01;
                            node.vy += dy * 0.01;
                        }
                        if (link.target === node) {
                            const dx = link.source.x - node.x;
                            const dy = link.source.y - node.y;
                            node.vx += dx * 0.01;
                            node.vy += dy * 0.01;
                        }
                    });

                    // Damping
                    node.vx *= 0.9;
                    node.vy *= 0.9;

                    // Update position
                    node.x += node.vx;
                    node.y += node.vy;

                    // Keep in bounds
                    node.x = Math.max(20, Math.min(svg.clientWidth - 20, node.x));
                    node.y = Math.max(20, Math.min(svg.clientHeight - 20, node.y));
                });

                renderGraph();

                // Check if simulation should stop
                const totalEnergy = nodes.reduce((sum, node) => 
                    sum + node.vx * node.vx + node.vy * node.vy, 0);
                
                if (totalEnergy < 0.01) {
                    clearInterval(simulation);
                    console.log('Simulation converged');
                }
            }, 16); // ~60 FPS

            // Stop simulation after 10 seconds maximum
            setTimeout(() => {
                clearInterval(simulation);
                console.log('Simulation timeout');
            }, 10000);
        }

        function getNodeColor(type) {
            const colors = {
                'function': '#3498db',
                'class': '#e74c3c',
                'variable': '#2ecc71',
                'reference': '#f39c12',
                'default': '#95a5a6'
            };
            return colors[type] || colors.default;
        }

        function showTooltip(event, node) {
            const tooltip = document.getElementById('tooltip');
            tooltip.innerHTML = \`
                <strong>\${node.name}</strong><br/>
                Type: \${node.type}<br/>
                Complexity: \${node.complexity || 1}<br/>
                Line: \${node.line || 'Unknown'}<br/>
                \${node.documentation ? 'Doc: ' + node.documentation : ''}
            \`;
            tooltip.style.left = (event.pageX + 10) + 'px';
            tooltip.style.top = (event.pageY - 28) + 'px';
            tooltip.style.opacity = '1';
        }

        function hideTooltip() {
            const tooltip = document.getElementById('tooltip');
            tooltip.style.opacity = '0';
        }

        function nodeClicked(node) {
            console.log('Node clicked:', node);
            // Could send message back to VS Code to navigate to definition
        }

        function resetView() {
            initializeGraph();
        }

        function fitToScreen() {
            // Recalculate layout to fit screen
            initializeGraph();
        }

        function toggleLabels() {
            showLabels = !showLabels;
            renderGraph();
        }

        function exportData() {
            const dataStr = JSON.stringify(graphData, null, 2);
            const blob = new Blob([dataStr], {type: "application/json"});
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "chaiscript-graph.json";
            a.click();
            URL.revokeObjectURL(url);
        }

        function refreshGraph() {
            console.log('Refreshing graph...');
            initializeGraph();
        }

        // Initialize the graph when the page loads
        document.addEventListener('DOMContentLoaded', function() {
            console.log('DOM loaded, initializing graph...');
            initializeGraph();
        });

        // Also try to initialize immediately in case DOMContentLoaded already fired
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initializeGraph);
        } else {
            initializeGraph();
        }
    </script>
</body>
</html>`;
  }

  private processGraphData(data: any): any {
    console.log('Processing graph data:', data);
    
    const graph = data.data?.graph || data.data?.callGraph || { nodes: [], edges: [] };
    
    // Convert edges to links format
    const links = (graph.edges || []).map((edge: any) => ({
      source: edge.from || edge.source,
      target: edge.to || edge.target,
      type: edge.type || edge.relationship,
      weight: edge.weight || 1
    }));

    // Process nodes
    const nodes = (graph.nodes || []).map((node: any) => ({
      id: node.id,
      name: node.name || node.label || node.id,
      type: node.type || 'default',
      complexity: node.complexity || 1,
      line: node.location?.line || node.line,
      documentation: node.documentation || node.properties?.documentation
    }));

    console.log('Processed nodes:', nodes.length, 'links:', links.length);

    return {
      nodes: nodes,
      links: links,
      nodeCount: nodes.length,
      edgeCount: links.length,
      type: data.type || 'Unknown',
      fileName: data.data?.fileName || 'Unknown',
      complexity: nodes.length > 0 ? Math.round(nodes.reduce((sum: number, n: any) => sum + (n.complexity || 1), 0) / nodes.length) : 0
    };
  }
}