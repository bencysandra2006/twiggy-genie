
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Msg = { me?: boolean; text: string; trace: string[] };
type PaymentMethod = 'COD' | 'UPI';

const api = async (url: string, body?: unknown) => {
  const res = await fetch(
    url,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined
  );

  const data = await res.json();

  if (!res.ok) throw new Error(data.message || 'Something went wrong');

  return data;
};

export default function Page() {
  const [me, setMe] = useState<any>(undefined);

  const load = useCallback(
    () => api('/api/auth/me').then(setMe).catch(() => setMe(null)),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  if (me === undefined) return <p className="auth">Loading…</p>;

  return me ? <Chat me={me} reload={load} /> : <Auth done={load} />;
}

function ProfileFields({ me }: { me?: any }) {
  return (
    <>
      <input name="name" placeholder="Name" defaultValue={me?.name} required />

      <input
        name="address"
        placeholder="Delivery address"
        defaultValue={me?.address}
        required
      />

      <select name="city" defaultValue={me?.city ?? 'Bengaluru'}>
        {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map(
          (c) => (
            <option key={c}>{c}</option>
          )
        )}
      </select>

      <select name="diet" defaultValue={me?.diet ?? 'veg'}>
        <option value="veg">Vegetarian</option>
        <option value="jain">Jain</option>
        <option value="eggetarian">Eggetarian</option>
        <option value="nonveg">Non-veg</option>
      </select>

      <input
        name="allergens"
        placeholder="Allergens, e.g. peanut, dairy"
        defaultValue={me?.allergens?.join(', ') ?? ''}
      />

      <input
        name="budget"
        type="number"
        min="1"
        placeholder="Default budget ₹"
        defaultValue={me?.budget ?? 500}
        required
      />
    </>
  );
}

function readForm(form: HTMLFormElement) {
  const f: any = Object.fromEntries(new FormData(form));

  if ('allergens' in f) {
    f.allergens = f.allergens
      .split(',')
      .map((s: string) => s.trim())
      .filter(Boolean);
  }

  if ('budget' in f) f.budget = Number(f.budget);

  return f;
}

function Auth({ done }: { done: () => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');

  return (
    <form
      className="auth"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');

        try {
          await api(
            `/api/auth/${signup ? 'signup' : 'login'}`,
            readForm(e.currentTarget)
          );
          done();
        } catch (x: any) {
          setError(x.message);
        }
      }}
    >
      <h1>Twiggy Genie</h1>

      <input name="email" type="email" placeholder="Email" required />

      <input
        name="password"
        type="password"
        placeholder="Password (8+ characters)"
        minLength={8}
        required
      />

      {signup && <ProfileFields />}

      <button className="primary">
        {signup ? 'Create account' : 'Log in'}
      </button>

      <button type="button" onClick={() => setSignup(!signup)}>
        {signup ? 'I have an account' : 'Sign up'}
      </button>

      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function Chat({ me, reload }: { me: any; reload: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [speak, setSpeak] = useState(false);

  // Checkout
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');
  const [checkoutReady, setCheckoutReady] = useState(false);

  // Restaurant discovery
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRestaurant, setSelectedRestaurant] = useState<any>(null);
  const [menu, setMenu] = useState<any[]>([]);
  const [blockedDishes, setBlockedDishes] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);

  const seen = useRef<Record<string, string>>({});
  const end = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    () => api('/api/cart').then(setCart).catch(() => {}),
    []
  );

  const discover = useCallback(async (query = '') => {
    setSearching(true);

    try {
      const params = new URLSearchParams({ limit: '12' });

      if (query.trim()) params.set('query', query.trim());

      const data = await api(`/api/restaurants?${params}`);
      setRestaurants(data.restaurants ?? []);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    discover();
  }, [discover]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs]);

  // Live order updates.
  useEffect(() => {
    const es = new EventSource('/api/orders/stream');

    es.onmessage = (e) => {
      const list = JSON.parse(e.data);
      setOrders(list);

      for (const o of list) {
        const before = seen.current[o.order_id];

        if (before && before !== o.status) {
          setMsgs((m) => [
            ...m,
            {
              text: `Order ${o.order_id} is now ${o.status
                .replaceAll('_', ' ')
                .toLowerCase()}.`,
              trace: [],
            },
          ]);
        }

        seen.current[o.order_id] = o.status;
      }
    };

    return () => es.close();
  }, []);

  const openRestaurant = async (restaurant: any) => {
    setSelectedRestaurant({
      ...restaurant,
      description: null,
    });
    setMenu([]);
    setBlockedDishes([]);
    setMenuLoading(true);

    try {
      const data = await api(
        `/api/restaurants/${restaurant.restaurant_id}/menu`
      );

      setSelectedRestaurant(data.restaurant);
      setMenu(data.dishes ?? []);
      setBlockedDishes(data.blocked ?? []);
    } catch (e: any) {
      alert(e.message);
      setSelectedRestaurant(null);
    } finally {
      setMenuLoading(false);
    }
  };

  const addDish = async (dish: any) => {
    try {
      const data = await api('/api/cart', {
        dish_id: dish.dish_id,
        quantity: 1,
        mode: 'add',
      });

      setCart(data);
    } catch (e: any) {
      alert(e.message);
    }
  };

  // Send a message, optionally carrying the selected checkout method.
  async function send(
    message: string,
    selectedPayment?: PaymentMethod
  ) {
    if (!message.trim() || busy) return;

    setBusy(true);
    setText('');

    setMsgs((m) => [
      ...m,
      { me: true, text: message, trace: [] },
      { text: '', trace: [] },
    ]);

    const patch = (f: (m: Msg) => Msg) =>
      setMsgs((m) => {
        const i = m.map((x) => !x.me).lastIndexOf(true);
        return m.map((x, j) => (j === i ? f(x) : x));
      });

    let reply = '';

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message,
          ...(selectedPayment
            ? { payment_method: selectedPayment }
            : {}),
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(
          (await res.json()).message || 'Chat request failed'
        );
      }

      const reader = res.body
        .pipeThrough(new TextDecoderStream())
        .getReader();

      let buf = '';

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;

        const parts = (buf + value).split('\n');
        buf = parts.pop()!;

        for (const line of parts) {
          if (!line.trim()) continue;

          const e = JSON.parse(line);

          if (e.type === 'text') {
            reply += e.delta;

            patch((m) => ({
              ...m,
              text: m.text + e.delta,
            }));

            // Show checkout controls when the assistant has produced a preview.
            if (
              /choose a payment method|भुगतान का तरीका चुनें|payment method choose|பணம் செலுத்தும் முறையைத் தேர்ந்தெடுத்து/i.test(
                reply
              )
            ) {
              setCheckoutReady(true);
            }

            // Hide checkout controls after an order is successfully placed.
            if (
              /order placed!|ऑर्डर हो गया है|order place ho gaya|உங்கள் ஆர்டர் செய்யப்பட்டது/i.test(
                reply
              )
            ) {
              setCheckoutReady(false);
            }
          }

          if (e.type === 'tool') {
            patch((m) => ({
              ...m,
              trace: [
                ...m.trace,
                `→ ${e.name} ${JSON.stringify(e.args)}`,
              ],
            }));
          }

          if (e.type === 'result') {
            patch((m) => ({
              ...m,
              trace: [
                ...m.trace,
                `← ${e.name}: ${e.ok ? 'ok' : e.data.message}`,
              ],
            }));

            refresh();
          }
        }
      }

      if (speak && reply) {
        speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
      }
    } catch (x: any) {
      patch((m) => ({
        ...m,
        text: x.message,
      }));
    }

    setBusy(false);
    refresh();
  }

  function listen() {
    const SR =
      (window as any).SpeechRecognition ??
      (window as any).webkitSpeechRecognition;

    if (!SR) {
      alert('Voice input is not supported in this browser.');
      return;
    }

    const r = new SR();
    r.lang = 'en-IN';
    r.onresult = (e: any) => setText(e.results[0][0].transcript);
    r.start();
  }

  const change = async (dish_id: string, quantity: number) => {
    await api('/api/cart', {
      dish_id,
      quantity,
      mode: 'set',
    })
      .then(setCart)
      .catch((e) => alert(e.message));
  };

  const searchWithClue = (clue: string) => {
    setSearchQuery(clue);
    setSelectedRestaurant(null);
    discover(clue);
  };

  return (
    <main>
      <header className="app-header">
        <div>
          <h1>Twiggy Genie</h1>
          <p className="muted">Food ordering, your way.</p>
        </div>

        <div className="header-actions">
          <button
            onClick={async () => {
              await api('/api/chat', { reset: true });
              setMsgs([]);
              setCheckoutReady(false);
            }}
          >
            <i className="bi bi-plus-circle" aria-hidden="true" /> New chat
          </button>

          <details className="profile-menu">
            <summary
              aria-label="Open profile menu"
              title="Profile and account"
            >
              <i className="bi bi-person-circle" aria-hidden="true" />
              <span>{me.name}</span>
              <i className="bi bi-chevron-down" aria-hidden="true" />
            </summary>

            <div className="profile-dropdown">
              <div className="profile-summary">
                <h3>{me.name}</h3>
                <p className="muted">{me.email}</p>
              </div>

              <form
                className="profile-form"
                onSubmit={async (e) => {
                  e.preventDefault();

                  try {
                    await api('/api/auth/profile', readForm(e.currentTarget));
                    await reload();
                    alert('Profile updated successfully.');
                  } catch (x: any) {
                    alert('Save failed: ' + x.message);
                  }
                }}
              >
                <ProfileFields me={me} />

                <button type="submit" className="primary full-width">
                  <i className="bi bi-check2-circle" aria-hidden="true" /> Save
                  profile
                </button>
              </form>

              <button
                className="full-width"
                onClick={async () => {
                  await api('/api/auth/logout', {});
                  reload();
                }}
              >
                <i className="bi bi-box-arrow-right" aria-hidden="true" /> Log
                out
              </button>
            </div>
          </details>
        </div>
      </header>

      {/* RESTAURANT DISCOVERY */}
      <section className="discovery">
        <div className="discovery-heading">
          <div>
            <h2>
              <i className="bi bi-shop" aria-hidden="true" /> Discover
              restaurants
            </h2>
            <p className="muted">
              Find your favourites or explore something new.
            </p>
          </div>
        </div>

        <form
          className="row discovery-search"
          onSubmit={(e) => {
            e.preventDefault();
            setSelectedRestaurant(null);
            discover(searchQuery);
          }}
        >
          <input
            className="grow"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Restaurant, dish, cuisine or a clue..."
            aria-label="Search restaurants and dishes"
          />

          <button className="primary" disabled={searching}>
            <i className="bi bi-search" aria-hidden="true" />{' '}
            {searching ? 'Searching...' : 'Search'}
          </button>
        </form>

        <p className="muted">Not sure what it was? Search using a clue.</p>

        <div className="clue-buttons">
          {['Dosa', 'Biryani', 'South Indian', 'Chinese'].map((clue) => (
            <button
              type="button"
              key={clue}
              onClick={() => searchWithClue(clue)}
            >
              {clue}
            </button>
          ))}
        </div>

        {selectedRestaurant ? (
          <div className="menu-view">
            <button
              type="button"
              onClick={() => {
                setSelectedRestaurant(null);
                setMenu([]);
                setBlockedDishes([]);
              }}
            >
              <i className="bi bi-arrow-left" aria-hidden="true" /> Back to
              restaurants
            </button>

            <div className="menu-heading">
              <div>
                <h2>{selectedRestaurant.name}</h2>
                <p className="muted">
                  {selectedRestaurant.cuisine} · ⭐{' '}
                  {selectedRestaurant.rating} ·{' '}
                  {selectedRestaurant.travel_minutes} min travel
                </p>
              </div>

              <span className="muted">
                {selectedRestaurant.open ? 'Open' : 'Closed'}
              </span>
            </div>

            {menuLoading ? (
              <p className="muted">Loading restaurant details and menu...</p>
            ) : (
              <>
                <div className="restaurant-description">
                  <h3>
                    <i className="bi bi-info-circle" aria-hidden="true" /> About
                    this restaurant
                  </h3>
                  <p>
                    {selectedRestaurant.description ||
                      'Description is not available for this restaurant yet.'}
                  </p>
                </div>

                <h3>
                  <i className="bi bi-card-list" aria-hidden="true" /> Menu
                </h3>

                <div className="dish-grid">
                  {menu.map((dish) => (
                    <article className="dish-card" key={dish.dish_id}>
                      <div>
                        <b>{dish.name}</b>
                        <p className="muted">
                          ₹{dish.price} · {dish.veg_type} · ⭐ {dish.rating}
                        </p>
                        <p className="muted">
                          {dish.prep_minutes} min preparation
                        </p>
                      </div>

                      <button
                        className="primary"
                        disabled={!selectedRestaurant.open}
                        onClick={() => addDish(dish)}
                      >
                        <i className="bi bi-plus-lg" aria-hidden="true" /> Add
                      </button>
                    </article>
                  ))}
                </div>

                {blockedDishes.length > 0 && (
                  <details className="blocked-dishes">
                    <summary>
                      <i className="bi bi-shield-exclamation" aria-hidden="true" />{' '}
                      {blockedDishes.length} dishes unavailable for your
                      profile
                    </summary>

                    {blockedDishes.map((dish) => (
                      <p className="muted" key={dish.dish_id}>
                        {dish.name}: {dish.reason}
                      </p>
                    ))}
                  </details>
                )}

                {!menu.length && (
                  <p className="muted">
                    No dishes are currently available for your profile.
                  </p>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="restaurant-grid">
              {restaurants.map((r) => (
                <article className="restaurant-card" key={r.restaurant_id}>
                  <div className="restaurant-art">
                    {r.cuisine.toLowerCase().includes('south')
                      ? '🥘'
                      : r.cuisine.toLowerCase().includes('chinese')
                        ? '🥡'
                        : r.cuisine.toLowerCase().includes('north')
                          ? '🍛'
                          : '🍽️'}
                  </div>

                  <h3>{r.name}</h3>
                  <p className="muted">{r.cuisine}</p>
                  <p className="restaurant-rating">
                    ⭐ {r.rating} <span>·</span> {r.travel_minutes} min travel
                  </p>

                  {r.dishes?.slice(0, 2).map((d: any) => (
                    <p className="muted dish-highlight" key={d.dish_id}>
                      {d.name} · ₹{d.price}
                    </p>
                  ))}

                  <button
                    className="primary"
                    onClick={() => openRestaurant(r)}
                  >
                    <i className="bi bi-eye" aria-hidden="true" /> View menu
                  </button>
                </article>
              ))}
            </div>

            {!searching && restaurants.length === 0 && (
              <p className="muted">
                No matching restaurants found. Try another search.
              </p>
            )}

            {searching && <p className="muted">Finding restaurants...</p>}
          </>
        )}
      </section>

      {/* GENIE CHAT */}
      <section className="genie-section">
        <div className="section-heading">
          <div>
            <h2>
              <i className="bi bi-stars" aria-hidden="true" /> Ask Genie
            </h2>
            <p className="muted">
              Tell Genie what you feel like eating.
            </p>
          </div>
          <span>✨ AI assistant</span>
        </div>

        <div className="log" aria-live="polite">
          {!msgs.length && (
            <p className="muted">
              Try: “Order something spicy under ₹300 that arrives in 30
              minutes, no peanuts”.
            </p>
          )}

          {msgs.map((m, i) => (
            <div key={i} className={m.me ? 'msg me' : 'msg'}>
              {m.trace.length > 0 && (
                <details
                  className="trace"
                  open={busy && i === msgs.length - 1}
                >
                  <summary>
                    {m.trace.filter((t) => t.startsWith('→')).length} tool
                    calls
                  </summary>

                  {m.trace.map((t, j) => (
                    <div key={j}>{t}</div>
                  ))}
                </details>
              )}

              {m.text || '…'}
            </div>
          ))}

          <div ref={end} />
        </div>

        {checkoutReady && (
          <div className="checkout-panel">
            <h3>
              <i className="bi bi-credit-card" aria-hidden="true" /> Choose
              payment method
            </h3>

            <div className="payment-options">
              <label className={paymentMethod === 'COD' ? 'payment-option selected' : 'payment-option'}>
                <input
                  type="radio"
                  name="payment"
                  value="COD"
                  checked={paymentMethod === 'COD'}
                  onChange={() => setPaymentMethod('COD')}
                />
                <span>
                  <b>Cash on Delivery</b>
                  <small>Pay when your order arrives.</small>
                </span>
              </label>

              <label className={paymentMethod === 'UPI' ? 'payment-option selected' : 'payment-option'}>
                <input
                  type="radio"
                  name="payment"
                  value="UPI"
                  checked={paymentMethod === 'UPI'}
                  onChange={() => setPaymentMethod('UPI')}
                />
                <span>
                  <b>UPI (Simulated)</b>
                  <small>Demo payment confirmation.</small>
                </span>
              </label>
            </div>

            <p className="demo-notice">
              <i className="bi bi-info-circle" aria-hidden="true" /> Demo only
              — no real money is transferred. UPI success is simulated.
            </p>

            <button
              className="primary full-width"
              disabled={busy}
              onClick={() => send('yes', paymentMethod)}
            >
              <i className="bi bi-check-circle" aria-hidden="true" /> Confirm
              order
            </button>
          </div>
        )}

        <form
          className="row genie-input"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <input
            className="grow"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What would you like?"
            aria-label="Message Genie"
          />

          <button type="button" onClick={listen}>
            <i className="bi bi-mic" aria-hidden="true" /> Mic
          </button>

          <button className="primary" disabled={busy}>
            <i className="bi bi-send" aria-hidden="true" />{' '}
            {busy ? 'Thinking...' : 'Send'}
          </button>
        </form>

        <label className="muted">
          <input
            type="checkbox"
            checked={speak}
            onChange={(e) => setSpeak(e.target.checked)}
          />{' '}
          <i className="bi bi-volume-up" aria-hidden="true" /> Read replies
          aloud
        </label>
      </section>

      {/* CART AND ORDERS */}
      <aside>
        <section className="side-section">
          <h2>
            <i className="bi bi-basket2" aria-hidden="true" /> Your cart
          </h2>

          {(!cart?.items || cart.items.length === 0) && (
            <p className="muted">Your cart is empty.</p>
          )}

          {cart?.items?.map((i: any) => (
            <div className="row cart-item" key={i.dish_id}>
              <span className="grow">
                {i.name}
                <br />
                <span className="muted">₹{i.line_total}</span>
              </span>

              <button
                aria-label="Remove one"
                onClick={() => change(i.dish_id, i.quantity - 1)}
              >
                −
              </button>

              {i.quantity}

              <button
                aria-label="Add one"
                onClick={() => change(i.dish_id, i.quantity + 1)}
              >
                +
              </button>
            </div>
          ))}

          {cart?.items?.length > 0 && (
            <>
              <p>
                <b>Total ₹{cart.total}</b> · ~{cart.eta_minutes} min
              </p>

              <button
                className="primary full-width"
                disabled={busy}
                onClick={() => send('Show me the preview of my cart')}
              >
                <i className="bi bi-receipt" aria-hidden="true" /> Review order
              </button>
            </>
          )}
        </section>

        <section className="side-section">
          <h2>
            <i className="bi bi-box-seam" aria-hidden="true" /> Your orders
          </h2>

          {!orders.length && (
            <p className="muted">Your orders will appear here.</p>
          )}

          {orders.map((o) => (
            <div className="order-item" key={o.order_id}>
              <b>{o.restaurant_name}</b>

              <p>₹{o.total}</p>

              <span className="muted">
                {o.status.replaceAll('_', ' ')}
              </span>

              <p className="muted">
                Payment: {o.payment_method ?? 'COD'} ·{' '}
                {(o.payment_status ?? 'PENDING').replaceAll('_', ' ')}
              </p>

              {o.payment_reference && (
                <p className="muted">
                  Reference: {o.payment_reference}
                </p>
              )}

              {['PLACED', 'ACCEPTED'].includes(o.status) && (
                <button
                  onClick={() =>
                    api('/api/orders', {
                      action: 'cancel',
                      order_id: o.order_id,
                    })
                      .then(() => refresh())
                      .catch((e) => alert(e.message))
                  }
                >
                  <i className="bi bi-x-circle" aria-hidden="true" /> Cancel
                </button>
              )}
            </div>
          ))}
        </section>
      </aside>
    </main>
  );
}
