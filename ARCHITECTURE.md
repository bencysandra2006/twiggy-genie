# Architecture

```mermaid
flowchart LR
    UI["Web chat and cart"] -->|"Session cookie"| API["Next.js API routes"]

    EXT["External MCP clients"] -->|"Bearer token"| MCP["MCP Streamable HTTP endpoint"]

    API --> AGENT["Genie AI agent"]
    AGENT -->|"In-memory MCP transport"| TOOLS["MCP tools"]
    AGENT --> GEMINI["Gemini API"]

    MCP --> TOOLS
    TOOLS --> COMMERCE["Commerce service"]
    API --> COMMERCE
    COMMERCE --> DB[("Neon PostgreSQL")]
```

`lib/domain.ts` holds pure rules, `lib/commerce.ts` is the only data path, and `lib/mcp.ts`, the REST routes and `lib/agent.ts` are thin layers over it. Genie uses the real MCP tools through the SDK's in-memory transport, avoiding an HTTP call from a serverless function to itself.

## Data model
`users` 1—n `tokens` (SHA-256 only); `restaurants` 1—n `dishes`; `users` 1—1 `carts` 1—n `cart_items`; `users` 1—n `confirmations`, `orders`; `users` 1—1 `agent_state`. Orders snapshot items, prices and address as JSON, so menu edits never change history. Prices are integer rupees.

## Why the confirmation lives in code
A prompt is advice; a database constraint is not. `place_order` accepts an id that is single-use (atomic `UPDATE ... WHERE used_at IS NULL`), expires in 5 minutes, is bound to one user and to a hash of cart, prices and address, and re-checks hours, city, diet and allergens in the same transaction. Above ₹2,000 the first call places nothing and returns a second id.

In Genie there is a further gate: the model never receives `place_order`. Code calls it only when the message right after a shown preview is a clear yes. "Yes but make it two" is not a yes. A model fooled by injected text has no tool that spends money.

External MCP clients are different: the server cannot tell whether the client's model asked its human, including for the second ₹2,000 confirmation. It relies on the client's tool approval. Closing this needs an out-of-band approval button in Twiggy's UI.

## Ask or act
The prompt asks one question only when the food or a reference is unknown ("something nice", "make it two" on an empty cart); otherwise it picks an option and previews, because nothing is bought without a yes. This part is model judgement and is what the evals need to measure.

## Guardrails
- Diet and allergens: filtered out of search, listed as blocked in menus, rejected on add, re-checked on preview and place. Unknown allergen names are rejected at signup.
- Allergies, "jain"/"vegetarian", price and ETA caps typed in chat are parsed by code and can only tighten the profile. The parser is regex-based (English, a little Hinglish); phrasing it misses is left to the model, except profile rules, which always hold.
- Injection: restaurant descriptions are never returned by any tool. No tool can change an address. Six restaurants in the dataset carry injected text.
- Allergen data is trusted from the dataset. A spot check of dish names against tags found no gaps; it is not a food-safety audit.

## Trade-offs
| Choice | Why | Cost |
|---|---|---|
| Own email/password auth, not Clerk | The eval-token contract needs users minted by API | No reset or OAuth |
| Direct Gemini REST loop, not Vercel AI SDK | Small, and full control of the order gate | We own the wire format |
| Status derived from elapsed time | No background workers on serverless | Persisted only when read |
| Search filtered in application code | 500 dishes per city | Move to SQL if the catalogue grows |
| SQL DDL in `lib/db.ts` | One idempotent seed step | No migration history |

## Corrections to the starting blueprint
Exact tool names (`add_to_cart`, not `update_cart`); confirmation id instead of a `userConfirmed` boolean; `ACCEPTED` and `OUT_FOR_DELIVERY` states; ETA is prep plus travel with no added buffer; no diet override flag.

## For the walkthrough: one eval failure
Fill in after running the evals: the intent, what happened, what you changed, and the re-run result.
