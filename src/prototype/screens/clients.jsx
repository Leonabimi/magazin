// screens/clients.jsx

function ClientsScreen() {
  const [selected, setSelected] = React.useState(window.CLIENTS[1].id);
  const client = window.CLIENTS.find(c => c.id === selected);
  const clientOrders = window.ORDERS.filter(o => o.client.id === client.id);

  return (
    <>
      <div className="page-hd">
        <div>
          <h1>Clients</h1>
          <div className="sub">{window.CLIENTS.length} active accounts · €56,850 outstanding</div>
        </div>
        <div className="actions">
          <button className="btn"><Icon name="download" />Export</button>
          <button className="btn-primary btn"><Icon name="plus" />New client</button>
        </div>
      </div>
      <div className="page-body">
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 16 }}>
          <div className="card" style={{ overflow: "hidden" }}>
            <table className="tbl">
              <thead><tr>
                <th style={{ width: 80 }}>ID</th>
                <th>Client</th>
                <th style={{ width: 100 }}>Tier</th>
                <th>Rep</th>
                <th className="num" style={{ width: 110 }}>Balance</th>
                <th style={{ width: 100 }}>Last order</th>
              </tr></thead>
              <tbody>
                {window.CLIENTS.map(c => (
                  <tr key={c.id} className={c.id === selected ? "selected" : ""} onClick={() => setSelected(c.id)}>
                    <td className="mono muted">{c.id}</td>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={c.name} color={c.color} size={24} /><div><div style={{ fontWeight: 500 }}>{c.name}</div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{c.city}</div></div></div></td>
                    <td><Pill kind={c.tier === "Platinum" ? "accent" : c.tier === "Gold" ? "warn" : ""}>{c.tier}</Pill></td>
                    <td className="muted">{c.rep}</td>
                    <td className="num" style={{ color: c.balance > 10000 ? "var(--danger)" : c.balance > 0 ? "var(--ink)" : "var(--ink-3)" }}>{fmtMoney(c.balance)}</td>
                    <td className="muted mono">{c.balance > 0 ? "3d ago" : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="card">
              <div className="card-hd">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Avatar name={client.name} color={client.color} size={36} />
                  <div>
                    <h3 style={{ fontSize: 15 }}>{client.name}</h3>
                    <div className="meta">{client.id} · {client.city} · {client.tier}</div>
                  </div>
                </div>
                <div className="actions"><button className="btn btn-sm"><Icon name="msg" size={12} /></button><button className="btn btn-sm btn-accent">New order</button></div>
              </div>
              <div style={{ padding: 16, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
                <Stat label="YTD revenue" v="€84,210" />
                <Stat label="Outstanding" v={fmtMoney(client.balance)} />
                <Stat label="Avg order" v="€1,418" />
              </div>
            </div>
            <div className="card">
              <div className="card-hd"><h3>Recent orders</h3><span className="meta">{clientOrders.length}</span></div>
              <div>
                {clientOrders.map(o => (
                  <div key={o.id} className="list-row">
                    <div className="grow">
                      <div className="title mono" style={{ fontSize: 12.5 }}>{o.id}</div>
                      <div className="sub">{o.placed} · {o.items} items · {o.channel}</div>
                    </div>
                    <div className="mono" style={{ fontWeight: 500 }}>{fmtMoney(o.total)}</div>
                    <Pill dot kind={o.stage === "pending" ? "warn" : o.stage === "delivered" ? "ok" : "accent"}>{window.STAGES.find(s => s.id === o.stage).label.split(" ")[0]}</Pill>
                  </div>
                ))}
                {clientOrders.length === 0 && <div className="empty">No orders yet</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

window.ClientsScreen = ClientsScreen;
