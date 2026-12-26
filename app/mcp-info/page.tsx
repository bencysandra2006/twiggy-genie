
'use client';

import { useEffect, useState } from 'react';

const tools = [
  {
    name: 'search_restaurants',
    description: 'Search restaurants by cuisine, location, price, rating and food preferences.',
  },
  {
    name: 'get_menu',
    description: 'Retrieve a restaurant menu with available and restricted dishes.',
  },
  {
    name: 'add_to_cart',
    description: 'Add dishes and quantities to the authenticated user cart.',
  },
  {
    name: 'view_cart',
    description: 'View cart items, restaurant details and total price.',
  },
  {
    name: 'preview_order',
    description: 'Preview the order and generate a time-limited confirmation ID.',
  },
  {
    name: 'place_order',
    description: 'Place an order using a valid preview confirmation ID.',
  },
  {
    name: 'track_order',
    description: 'Check the current status of an existing order.',
  },
  {
    name: 'cancel_order',
    description: 'Cancel an eligible order belonging to the authenticated user.',
  },
];

const buttonStyle = {
  background: '#16834a',
  color: '#ffffff',
  border: 0,
  borderRadius: 8,
  padding: '12px 17px',
  fontWeight: 600,
  cursor: 'pointer',
} as const;

export default function MCPInfoPage() {
  const [endpoint, setEndpoint] = useState('/mcp');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    setEndpoint(`${window.location.origin}/mcp`);
  }, []);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setMessage('Unable to copy. Please copy the text manually.');
    }
  }

  async function generateToken() {
    setLoading(true);
    setMessage('');
    setToken('');

    try {
      const response = await fetch('/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diet: 'veg',
          allergens: ['peanut'],
          city: 'Bengaluru',
          budget: 500,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.token) {
        throw new Error(data.message || data.error || 'Token generation failed.');
      }

      setToken(data.token);
      setMessage('Test token generated successfully.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Something went wrong.'
      );
    } finally {
      setLoading(false);
    }
  }

  const cardStyle = {
    background: 'var(--card, #ffffff)',
    border: '1px solid var(--border, #e5e7eb)',
    borderRadius: 14,
    padding: 20,
  } as const;

  return (
    <main style={{
      maxWidth: 960,
      margin: '0 auto',
      padding: '40px 20px 80px',
      color: 'var(--foreground, #17211b)',
    }}>
      <a href="/" style={{ color: '#16834a', textDecoration: 'none' }}>
        ← Back to Twiggy Genie
      </a>

      <header style={{ margin: '32px 0' }}>
        <div style={{
          color: '#16834a',
          fontWeight: 700,
          fontSize: 13,
          letterSpacing: 1.5,
        }}>
          DEVELOPER DOCUMENTATION
        </div>

        <h1 style={{ fontSize: 36, margin: '10px 0' }}>
          Remote MCP Server
        </h1>

        <p style={{ color: 'var(--muted, #667085)', lineHeight: 1.7 }}>
          Connect AI assistants and MCP-compatible clients to Twiggy Genie
          through the Model Context Protocol.
        </p>
      </header>

      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>Connection details</h2>

        <p style={{ color: '#16834a', fontWeight: 600 }}>
          ● Remote server endpoint
        </p>

        <div style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}>
          <code style={{
            flex: 1,
            minWidth: 220,
            padding: 13,
            background: 'var(--surface, #f3f5f4)',
            borderRadius: 8,
            overflowWrap: 'anywhere',
          }}>
            {endpoint}
          </code>

          <button
            onClick={() => copy(endpoint, 'endpoint')}
            style={buttonStyle}
          >
            {copied === 'endpoint' ? 'Copied!' : 'Copy endpoint'}
          </button>
        </div>

        <p style={{ fontSize: 13, color: 'var(--muted, #667085)' }}>
          Transport: Streamable HTTP · Authentication: Bearer token · Method: POST
        </p>
      </section>

      <section style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>Generate a test access token</h2>

        <p style={{ color: 'var(--muted, #667085)', lineHeight: 1.6 }}>
          Generate a fresh evaluation user and bearer token for connecting
          to the remote MCP server.
        </p>

        <button
          onClick={generateToken}
          disabled={loading}
          style={{ ...buttonStyle, opacity: loading ? 0.6 : 1 }}
        >
          {loading ? 'Generating...' : 'Generate test token'}
        </button>

        {message && (
          <p role="status" style={{ marginTop: 14, fontSize: 14 }}>
            {message}
          </p>
        )}

        {token && (
          <div style={{ marginTop: 18 }}>
            <p style={{ fontWeight: 600 }}>Your bearer token</p>

            <code style={{
              display: 'block',
              padding: 14,
              background: 'var(--surface, #f3f5f4)',
              borderRadius: 8,
              overflowWrap: 'anywhere',
            }}>
              {token}
            </code>

            <button
              onClick={() => copy(token, 'token')}
              style={{ ...buttonStyle, marginTop: 12 }}
            >
              {copied === 'token' ? 'Copied!' : 'Copy token'}
            </button>

            <p style={{ color: '#b45309', fontSize: 13 }}>
              Keep this token private. Never publish it or commit it to GitHub.
            </p>
          </div>
        )}
      </section>

      <section style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>Connect using MCP Inspector</h2>

        <ol style={{ lineHeight: 2 }}>
          <li>Open MCP Inspector.</li>
          <li>Select Streamable HTTP transport.</li>
          <li>Enter the remote endpoint shown above.</li>
          <li>Configure HTTP request headers.</li>
          <li>Add the header name <code>Authorization</code>.</li>
          <li>Set its value to <code>Bearer YOUR_TOKEN</code>, using your generated token.</li>
          <li>Connect and inspect the available tools.</li>
        </ol>

        <a
          href="https://github.com/modelcontextprotocol/inspector"
          target="_blank"
          rel="noreferrer"
          style={{ color: '#16834a', fontWeight: 600 }}
        >
          Open MCP Inspector →
        </a>
      </section>

      <section style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>Available MCP tools (8)</h2>

        <div style={{ display: 'grid', gap: 12 }}>
          {tools.map((tool, index) => (
            <div key={tool.name} style={{
              padding: 14,
              border: '1px solid var(--border, #e5e7eb)',
              borderRadius: 10,
            }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span style={{ color: '#16834a', fontWeight: 700 }}>
                  {String(index + 1).padStart(2, '0')}
                </span>
                <code style={{ fontWeight: 700 }}>{tool.name}</code>
              </div>

              <p style={{
                marginBottom: 0,
                color: 'var(--muted, #667085)',
                lineHeight: 1.5,
              }}>
                {tool.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer style={{
        marginTop: 30,
        textAlign: 'center',
        color: 'var(--muted, #667085)',
        fontSize: 13,
      }}>
        Twiggy Genie · Remote MCP Server · Version 1.0.0
      </footer>
    </main>
  );
}
