// screens/owner-tools.tsx — the staff tools as Owner pages (Alerts, Team load, Stock levels, Shop prices, Receivables, Driver cash), so the owner sees everything

import * as React from 'react'
import { DriverCash } from './cash.tsx'
import { ShopPricesPanel } from './shop-prices.tsx'
import { FinanceAR, ManagerAlerts, ManagerTeamLoad, WarehouseInventory } from './employee-shell.tsx'
import { PageHead, SearchBox } from './shared.tsx'
import { t } from '../../i18n.ts'

export type OwnerTool = 'alerts' | 'teamload' | 'stock' | 'prices' | 'receivables' | 'drivercash'

// A function, so each title is translated in the language chosen at render time.
const head = (tool: OwnerTool): [title: string, sub: string] => ({
  alerts:      [t("Alerts"), t("What needs a look today")],
  teamload:    [t("Team load"), t("Orders at each step, live")],
  stock:       [t("Stock levels"), t("Stock against par levels, lowest first")],
  prices:      [t("Shop prices"), t("Prices agreed with each shop")],
  receivables: [t("Receivables"), t("Unpaid invoices by days past due")],
  drivercash:  [t("Driver cash"), t("Count each driver's cash against what they took at the door")],
} as Record<OwnerTool, [string, string]>)[tool]

export function OwnerToolScreen({ tool, orders, products, businesses }: { tool: OwnerTool; orders; products; businesses }) {
  const [q, setQ] = React.useState("")
  const [title, sub] = head(tool)
  return (<>
    <PageHead title={title} sub={sub} actions={tool === "receivables" ? <SearchBox value={q} onChange={setQ} placeholder={t("Search orders or businesses")} width={240} /> : null} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {tool === "alerts" && <ManagerAlerts orders={orders} products={products} businesses={businesses} />}
      {tool === "teamload" && <ManagerTeamLoad orders={orders} />}
      {tool === "stock" && <WarehouseInventory products={products} />}
      {tool === "prices" && <ShopPricesPanel businesses={businesses} products={products} />}
      {tool === "receivables" && <FinanceAR q={q} businesses={businesses} />}
      {tool === "drivercash" && <DriverCash canConfirm />}
    </div>
  </>)
}
