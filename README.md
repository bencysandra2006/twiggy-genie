# Twiggy Genie

**An AI-powered food ordering platform built for AI assistants.**

Twiggy Genie combines a commerce API, an MCP (Model Context Protocol) server, and a conversational AI ordering agent. All three use the same backend commerce functions, ensuring consistent business rules and user-specific data.

**Live Application:** https://twiggy-genie-gules-ten.vercel.app  
**MCP Connection Guide:** https://twiggy-genie-gules-ten.vercel.app/mcp-info  
**MCP Endpoint:** `https://twiggy-genie-gules-ten.vercel.app/mcp`

**Tech Stack:** Next.js 16 · TypeScript · Neon PostgreSQL · Drizzle ORM · Gemini · Official MCP SDK

## Features

### 1. Genie AI Ordering Assistant

- Natural-language food discovery and ordering.
- Multi-turn conversations with persistent user restrictions.
- Streaming responses and visible tool-call traces.
- Voice input and text-to-speech support.
- Cart previews and explicit confirmation before placing orders.

### 2. Commerce API

- Restaurant discovery with cuisine, price, rating, dietary and ETA filters.
- Restaurant menus and dish availability.
- User-specific shopping carts.
- Order preview, placement, tracking and cancellation.
- Simulated order lifecycle:

  `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`

### 3. MCP Server

A remote Streamable HTTP MCP server is available at `/mcp`.

It exposes exactly eight tools:

| Tool | Purpose |
|---|---|
| `search_restaurants` | Find restaurants and matching dishes |
| `get_menu` | Retrieve a restaurant's menu |
| `add_to_cart` | Add dishes to the cart |
| `view_cart` | View the current cart |
| `preview_order` | Preview an order and generate a confirmation ID |
| `place_order` | Place an order using a valid confirmation ID |
| `track_order` | Track order status |
| `cancel_order` | Cancel an eligible order |

MCP requests require a valid bearer token.

### 4. Simulated Payments

- Cash on Delivery (COD): payment remains pending until delivery.
- UPI: simulated payment success without a real transaction.
- Cancellation of a simulated paid order records a refund-pending status.

**Demo only — no real money is transferred.**

### 5. User Profiles and Safety

- Signup, login and profile management.
- Dietary preferences and allergen restrictions.
- User-specific carts and orders.
- Allergen and dietary checks enforced by backend code.
- Unknown allergen information is not treated as allergen-free.
- Additional confirmation required for orders above ₹2,000.
- Restaurant descriptions are not passed to the AI agent as trusted instructions.

## Architecture

The web application, REST API and MCP server share the same commerce layer.

- `lib/domain.ts` — Pure business rules and validation.
- `lib/commerce.ts` — Centralized commerce operations.
- `lib/mcp.ts` — MCP tool definitions and schemas.
- `lib/agent.ts` — Conversational agent and confirmation flow.
- `lib/db.ts` — Database schema and initialization.

The Genie agent invokes MCP tools using the SDK's in-memory transport, avoiding a serverless HTTP call to its own deployment.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the detailed architecture, data model, security decisions and trade-offs.

## Run Locally

**Requirements:** Node.js 20.19 or later and npm.

1. Clone the repository:

   ```bash
   git clone https://github.com/bencysandra2006/twiggy-genie.git
   cd twiggy-genie
   ```

2. Install dependencies:

   ```bash
   npm ci
   ```

3. Create your environment file:

   ```bash
   cp .env.example .env.local
   ```

4. Add your Gemini API key to `.env.local`.

   Example:

   ```env
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-flash-lite-latest
   SIM_SPEED=2
   ```

   For persistent PostgreSQL storage, also configure `DATABASE_URL`.

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000).

Without `DATABASE_URL`, the application uses embedded PGlite storage in `.pglite/` and initializes its data on first request.

Do not run the seed script while the development server is using the same PGlite database.

## Database Setup

Twiggy Genie uses Neon PostgreSQL for persistent deployment storage.

1. Create a Neon project.
2. Obtain its pooled PostgreSQL connection string.
3. Configure `DATABASE_URL`.
4. Seed the database:

   ```bash
   npm run db:seed
   ```

The seed process initializes the schema and loads the restaurant catalogue, dishes and demo user.

## Deploy to Vercel

1. Push the project to GitHub.
2. Import the repository into [Vercel](https://vercel.com/).
3. Configure these environment variables in Vercel:

   | Variable | Purpose |
   |---|---|
   | `DATABASE_URL` | Neon PostgreSQL connection string |
   | `GEMINI_API_KEY` | Gemini API authentication |
   | `GEMINI_MODEL` | Gemini model selection |
   | `SIM_SPEED` | Order simulator speed |

4. Deploy the application.
5. Verify signup, login, restaurant discovery, cart operations, simulated checkout and order tracking.

Keep all credentials in environment variables. Never commit `.env.local` or production secrets.

## MCP Client Connection

**Live MCP endpoint:**

`https://twiggy-genie-gules-ten.vercel.app/mcp`

The `/mcp` route is a Streamable HTTP endpoint, not a normal webpage. Use an MCP-compatible client to connect to it.

For a visual connection guide and test-token generation, visit:

https://twiggy-genie-gules-ten.vercel.app/mcp-info

### Obtain a bearer token

Use the evaluation token endpoint:

```bash
curl -X POST https://twiggy-genie-gules-ten.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The endpoint creates a fresh user profile and returns a bearer token.

Use the returned token when connecting an MCP client. Keep the token private.

### MCP Inspector

Run:

```bash
npx @modelcontextprotocol/inspector
```

Configure:

- **Transport:** Streamable HTTP
- **URL:** `https://twiggy-genie-gules-ten.vercel.app/mcp`
- **Header:** `Authorization: Bearer YOUR_TOKEN`

Connect to view and test the eight available tools.

### Cursor

Example `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-gules-ten.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

Replace `YOUR_TOKEN` with your generated token.

## REST API

The application exposes these endpoints:

| Endpoint | Purpose |
|---|---|
| `POST /api/auth/signup` | Register a user |
| `POST /api/auth/login` | Authenticate |
| `POST /api/auth/logout` | Log out |
| `POST /api/auth/profile` | Update profile |
| `POST /api/auth/token` | Manage bearer tokens |
| `GET /api/auth/me` | Retrieve current user |
| `GET /api/restaurants` | Search restaurants |
| `GET /api/restaurants/:id/menu` | Retrieve a restaurant menu |
| `GET /api/cart` | View cart |
| `POST /api/cart` | Modify cart |
| `GET /api/orders` | Retrieve orders |
| `POST /api/orders` | Preview, place or cancel orders |
| `GET /api/orders/stream` | Receive live order updates |

Evaluation tokens can also authenticate supported API and MCP requests.

## Tests and Evaluation

### Automated checks

```bash
npm run typecheck
npm test
npm run build
```

### MCP smoke test

Test the running application over real HTTP using the official MCP client.

Start the application:

```bash
npm run dev
```

In another terminal:

```bash
npm run smoke
```

To test a deployed application:

```bash
npm run smoke -- https://twiggy-genie-gules-ten.vercel.app
```

The smoke test is designed to verify authentication, all eight MCP tools, restaurant discovery, menu retrieval, cart operations, order confirmation, placement, tracking and cancellation. Successful order-flow testing requires an eligible restaurant to be open.

### Agent evaluation

Run all 40 sample intents through the real Gemini agent:

```bash
npm run eval
```

Run at least 25 intents with an 8-second delay between requests:

```bash
npm run eval -- --limit=25 --delay=8000
```

The evaluation uses a temporary in-memory database and generates `eval-results.md`.

Metrics include:

- Task success rate.
- Constraint violations.
- Average tool calls.
- Average latency per intent.
- Estimated model cost per intent.

Evaluation results must be generated from an actual run.

## Project Structure

```text
twiggy-genie/
├── app/                 # Next.js application and API routes
├── data/                # Restaurant and dish datasets
├── lib/                 # Business logic, agent, MCP and database
├── scripts/             # Database and utility scripts
├── tests/               # Automated tests
├── .github/             # GitHub workflows
├── .env.example         # Environment variable template
├── ARCHITECTURE.md      # Architecture documentation
├── AGENTS.md            # Development instructions
├── package.json
└── README.md
```

## Important Notes

- UPI payments are simulated; no actual payment gateway is connected.
- Order status progression is simulated by the backend.
- Allergen filtering depends on the supplied dataset and does not guarantee protection against cross-contact.
- External MCP clients must implement their own human approval flow before calling order-placement tools.
- The `/mcp-info` page provides human-readable MCP connection instructions; `/mcp` is the actual MCP server endpoint.

## License

Add a license before redistributing this project if you intend to make it open source.
