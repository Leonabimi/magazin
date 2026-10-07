// screens/orders.jsx — pipeline kanban + drawer

function OrdersScreen({ orders, setOrders, onOpenOrder }) {
  const [filter, setFilter] = React.useState("all");
  const [view, setView] = React.useState("board");

  const visible = orders.filter(o => filter === "all" || o.priority.toLowerCase() === filter);

  const advance = (id) => {
    setOrders(prev => prev.map(o => {
      if (o.id !== id) return o;
      const i = window.STAGES.findIndex(s => s.id === o.stage);
      return { ...o, stage: window.STAGES[Math.min(i + 1, window.STAGES.length - 1)].id };
    }));
  };

  return (
    <>
      <div className="page-hd">
        <div>
          <h1>Orders</h1>
          <div className="sub">{orders.length} total · {orders.filter(o => o.stage === "pending").length} awaiting approval</div>
        </div>
        <div className="actions">
          <div className="seg">
            <button aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
            <button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          </div>
          <button className="btn"><Icon name="filter" size={13} />Filter</button>
          <button className="btn"><Icon name="download" />Export</button>
          <button className="btn-accent btn"><Icon name="plus" />New order</button>
        </div>
      </div>
      <div className="page-body">
        <div className="filterbar">
          <button className={`chip`} aria-selected={filter === "all"} onClick={() => setFilter("all")}>All <span className="count">{orders.length}</span></button>
          <button className={`chip`} aria-selected={filter === "high"} onClick={() => setFilter("high")}>High priority <span className="count">{orders.filter(o => o.priority === "High").length}</span></button>
          <button className={`chip`} aria-selected={filter === "normal"} onClick={() => setFilter("normal")}>Normal <span className="count">{orders.filter(o => o.priority === "Normal").length}</span></button>
          <button className={`chip`} aria-selected={filter === "low"} onClick={() => setFilter("low")}>Low <span className="count">{orders.filter(o => o.priority === "Low").length}</span></button>
          <span style={{ width: 1, height: 20, background: "var(--line)", margin: "0 4px" }} />
          <button className="chip"><Icon name="users" size={12} />Any client</button>
          <button className="chip"><Icon name="clock" size={12} />Today</button>
          <button className="chip"><Icon name="msg" size={12} />Any channel</button>
        </div>

        {view === "board" ? (
          <div className="board">
            {window.STAGES.map(stage => {
              const items = visible.filter(o => o.stage === stage.id);
              const total = items.reduce((a, o) => a + o.total, 0);
              return (
                <div className="col" key={stage.id}>
                  <div className="col-hd">
                    <span className="dot" style={{ background: stage.dot }} />
                    <span>{stage.label}</span>
                    <span className="count">{items.length} · {fmtMoney(total)}</span>
                  </div>
                  <div className="col-body">
                    {items.map(o => <OrderCard key={o.id} order={o} onOpen={onOpenOrder} onAdvance={advance} />)}
                    {items.length === 0 && <div className="empty" style={{ padding: 24, fontSize: 12 }}>Empty</div>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="card" style={{ overflow: "hidden" }}>
            <table className="tbl">
              <thead><tr>
                <th style={{ width: 100 }}>ID</th>
                <th>Client</th>
                <th style={{ width: 110 }}>Channel</th>
                <th style={{ width: 70 }}>Items</th>
                <th className="num" style={{ width: 110 }}>Total</th>
                <th style={{ width: 90 }}>Priority</th>
                <th style={{ width: 160 }}>Stage</th>
                <th style={{ width: 100 }}>Placed</th>
              </tr></thead>
              <tbody>
                {visible.map(o => (
                  <tr key={o.id} onClick={() => onOpenOrder(o.id)}>
                    <td className="mono">{o.id}</td>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={22} />{o.client.name}</div></td>
                    <td className="muted">{o.channel}</td>
                    <td className="num muted">{o.items}</td>
                    <td className="num">{fmtMoney(o.total)}</td>
                    <td>{o.priority === "High" ? <Pill kind="danger">High</Pill> : o.priority === "Low" ? <Pill>Low</Pill> : <Pill kind="info">Normal</Pill>}</td>
                    <td><Pill dot kind={o.stage === "pending" ? "warn" : o.stage === "approved" ? "info" : o.stage === "delivered" ? "ok" : "accent"}>{window.STAGES.find(s => s.id === o.stage).label.split(" ")[0]}</Pill></td>
                    <td className="muted mono">{o.placed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function OrderCard({ order, onOpen, onAdvance }) {
  const stage = window.STAGES.find(s => s.id === order.stage);
  return (
    <div className="tkt" onClick={() => onOpen(order.id)}>
      <div className="tkt-hd">
        <span className="tkt-id">{order.id}</span>
        {order.priority === "High" && <Pill kind="danger">High</Pill>}
      </div>
      <div>
        <div className="tkt-cl">{order.client.name}</div>
        <div className="tkt-meta">
          <Avatar name={order.client.name} color={order.client.color} size={18} />
          <span>{order.client.city}</span>
          <span>·</span>
          <span className="mono">{order.channel}</span>
        </div>
      </div>
      <div className="tkt-foot">
        <span className="mono" style={{ color: "var(--ink-3)", fontSize: 11 }}>{order.items} items · {order.placed}</span>
        <span className="tkt-amt">{fmtMoney(order.total)}</span>
      </div>
      {order.stage !== "delivered" && (
        <div style={{ display: "flex", gap: 6, paddingTop: 8, borderTop: "1px dashed var(--line)" }}>
          <button className="btn btn-sm" style={{ flex: 1 }} onClick={(e) => { e.stopPropagation(); onOpen(order.id); }}>Open</button>
          <button className="btn btn-sm btn-accent" onClick={(e) => { e.stopPropagation(); onAdvance(order.id); }}>
            {order.stage === "pending" ? "Approve" : order.stage === "approved" ? "Send to pick" : order.stage === "picking" ? "Dispatch" : "Confirm"}
          </button>
        </div>
      )}
      {order.driver && (
        <div className="tkt-meta" style={{ paddingTop: 6, borderTop: "1px dashed var(--line)" }}>
          <Icon name="truck" size={12} /><span>{order.driver}</span><span>·</span><span className="mono">ETA {order.eta || "—"}</span>
        </div>
      )}
    </div>
  );
}

function OrderDrawer({ order, onClose, onAdvance, onReject }) {
  if (!order) return null;
  const stage = window.STAGES.find(s => s.id === order.stage);
  const lines = order.lines.map(l => {
    const p = window.PRODUCTS.find(p => p.sku === l.sku) || { name: l.sku, price: 0, sku: l.sku };
    return { ...l, ...p };
  });
  const subtotal = lines.reduce((a, l) => a + l.qty * (l.price || 0), 0);
  const vat = subtotal * 0.10;
  const total = subtotal + vat;

  return (
    <div className="drawer" onClick={onClose}>
      <div className="drawer-pnl" onClick={e => e.stopPropagation()}>
        <div className="drw-hd">
          <button className="iconbtn" onClick={onClose}><Icon name="x" size={14} /></button>
          <div style={{ flex: 1 }}>
            <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {order.id}
              {order.priority === "High" && <Pill kind="danger">High priority</Pill>}
            </h2>
            <div className="meta">{order.placed} · {order.channel} · {order.client.name}</div>
          </div>
          <button className="iconbtn"><Icon name="msg" size={14} /></button>
          <button className="iconbtn"><Icon name="download" size={14} /></button>
        </div>
        <div className="drw-body">
          <div style={{ marginBottom: 18 }}>
            <Pipeline stage={order.stage} />
          </div>

          <div className="section-grid-2" style={{ marginBottom: 18 }}>
            <Block label="Client">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Avatar name={order.client.name} color={order.client.color} size={32} />
                <div>
                  <div style={{ fontWeight: 500 }}>{order.client.name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--mono)" }}>{order.client.id} · {order.client.tier}</div>
                </div>
              </div>
              <div style={{ marginTop: 10, fontSize: 12, color: "var(--ink-3)" }}>{order.client.city} · Acct rep: {order.client.rep}</div>
            </Block>
            <Block label="Balance & limits">
              <KV k="Outstanding" v={fmtMoney(order.client.balance)} />
              <KV k="Credit limit" v={fmtMoney(20000)} />
              <KV k="Credit used" v={`${Math.round(order.client.balance / 200)}%`} />
            </Block>
          </div>

          <Block label="Line items">
            <table className="tbl" style={{ fontSize: 12.5 }}>
              <thead><tr>
                <th>SKU</th>
                <th>Product</th>
                <th className="num" style={{ width: 60 }}>Qty</th>
                <th className="num" style={{ width: 80 }}>Unit</th>
                <th className="num" style={{ width: 90 }}>Subtotal</th>
              </tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="mono" style={{ color: "var(--ink-3)" }}>{l.sku}</td>
                    <td>{l.name}</td>
                    <td className="num">{l.qty}</td>
                    <td className="num muted">{fmtMoney(l.price)}</td>
                    <td className="num">{fmtMoney(l.qty * l.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ padding: "12px 14px", display: "grid", gridTemplateColumns: "1fr auto", gap: 6, fontSize: 12.5 }}>
              <span style={{ color: "var(--ink-3)" }}>Subtotal</span><span className="mono num">{fmtMoney(subtotal)}</span>
              <span style={{ color: "var(--ink-3)" }}>VAT (10%)</span><span className="mono num">{fmtMoney(vat)}</span>
              <span style={{ fontWeight: 600 }}>Total</span><span className="mono num" style={{ fontWeight: 600 }}>{fmtMoney(total)}</span>
            </div>
          </Block>

          <Block label="Activity">
            <div className="log-item"><span className="ts">10:42</span><div className="ic-ring" style={{ color: "var(--accent)" }}><Icon name="cart" size={11} /></div><div>Order placed via Portal — by Júlia P.</div></div>
            <div className="log-item"><span className="ts">10:44</span><div className="ic-ring" style={{ color: "var(--info)" }}><Icon name="bolt" size={11} /></div><div>Auto stock-check passed — all items reservable</div></div>
            <div className="log-item"><span className="ts">10:44</span><div className="ic-ring" style={{ color: "var(--warn)" }}><Icon name="alert" size={11} /></div><div>Credit check — €1,842 within €20,000 limit</div></div>
          </Block>
        </div>
        <div className="drw-foot">
          {order.stage === "pending" && <button className="btn" onClick={() => onReject(order.id)}><Icon name="x" size={13} />Reject</button>}
          <button className="btn"><Icon name="msg" size={13} />Comment</button>
          <span style={{ flex: 1 }} />
          {order.stage !== "delivered" && (
            <button className="btn-accent btn btn-lg" onClick={() => onAdvance(order.id)}>
              <Icon name="check" size={14} />
              {order.stage === "pending" ? "Approve order" : order.stage === "approved" ? "Send to picking" : order.stage === "picking" ? "Dispatch" : "Confirm delivery"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Block({ label, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 10.5, fontFamily: "var(--mono)", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--ink-3)", marginBottom: 8 }}>{label}</div>
      <div style={{ background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden" }}>
        <div style={{ padding: 14 }}>{children}</div>
      </div>
    </div>
  );
}

function KV({ k, v }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, padding: "3px 0" }}>
      <span style={{ color: "var(--ink-3)" }}>{k}</span>
      <span className="mono">{v}</span>
    </div>
  );
}

Object.assign(window, { OrdersScreen, OrderDrawer });
