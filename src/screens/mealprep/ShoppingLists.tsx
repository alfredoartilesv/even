import { useCallback, useEffect, useRef, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import {
  addToList,
  checkout,
  createList,
  deleteList,
  listItems,
  listLists,
  renameList,
  restoreList,
  tripItems,
  undoCheckout,
  updateTrip,
  type ShoppingList,
  type TripItem,
} from "../../domain/mealprep/lists";
import { formatQuantity, removeShoppingItem, setShoppingChecked, type ShoppingItem } from "../../domain/mealprep/shopping";
import { deleteTrip, knownShops, listTrips, restoreTrip, type Trip } from "../../domain/mealprep/spending";
import { getCurrency } from "../../domain/alcohol/alcohol";
import { timeZone, today } from "../../ui/common";
import { fmtDM, fmtMonth, fmtWeekday, Sheet, Svg, Toggle, useSay } from "../../ui/kit";
import { useWide } from "../../ui/wide";

/**
 * Shopping (2.0): several named lists, each opened to tick what is bought, then Checkout: the shop
 * and the total. Checkout deletes the list by default; only when something is left unticked does a
 * switch "Delete the list after" appear, and off keeps what is left. History lists the trips month
 * by month, each opening ready to change.
 */

const money = (n: number, cur: string) => n.toLocaleString("en-GB", { style: "currency", currency: cur });

export function ShoppingLists({ db, version, onChanged, desk = false }: { db: SqlDriver; version: number; onChanged: () => void; desk?: boolean }) {
  const say = useSay();
  const [lists, setLists] = useState<ShoppingList[] | null>(null);
  const [open, setOpen] = useState<ShoppingList | null>(null);
  const [local, setLocal] = useState(0);
  const ref = useRef<HTMLElement>(null);
  const wide = useWide(ref);
  useEffect(() => {
    void listLists(db).then(setLists);
  }, [db, version, local]);
  const changed = () => {
    setLocal((n) => n + 1);
    onChanged();
  };
  // On a computer the lists stay on the left and the one picked (the first with something to buy, at
  // first) or the history opens beside them; on a phone each opens on its own, with a back button.
  const shown = open ?? (!lists ? null : (lists.find((l) => l.open > 0) ?? lists[0] ?? null));
  const picker = (
    <>
      {lists === null ? (
        <p className="v-empty">Loading</p>
      ) : lists.length === 0 ? (
        <p className="v-empty">No lists. Add one, or add a recipe from Recipes.</p>
      ) : (
        lists.map((l) => (
          <button
            key={l.id ?? "old"}
            type="button"
            className="v-row-btn"
            aria-current={(wide || desk) && shown?.id === l.id ? "true" : undefined}
            onClick={() => setOpen(l)}
          >
            <span className="v-grow">
              <b>{l.name}</b>
            </span>
            <span className="v-muted">{l.open ? `${l.open} to buy` : "All bought"}</span>
            <span className="v-chev">{Svg.chev}</span>
          </button>
        ))
      )}
      <button
        type="button"
        className="v-btn-2 v-wide"
        style={{ marginTop: 10 }}
        onClick={async () => {
          const id = await createList(db, "New list");
          changed();
          setOpen({ id, name: "New list", open: 0, total: 0, createdAt: Date.now() });
          say("List added", async () => {
            await deleteList(db, id);
            changed();
          });
        }}
      >
        New list
      </button>
      {!desk && <Spending db={db} version={version + local} onChanged={changed} />}
    </>
  );
  const beside = shown ? (
    <ListView key={shown.id ?? "old"} db={db} list={shown} version={version + local} onBack={() => setOpen(null)} onChanged={changed} />
  ) : (
    <p className="v-empty">Pick a list, or start one.</p>
  );
  // On a computer (web canvas, Shopping C): the lists, the one open, and what was spent, side by side like a mail app.
  if (desk)
    return (
      <section aria-label="Shopping lists" ref={ref} className="v-desk-three">
        <div className="v-desk-card">
          <div className="v-desk-card-head">
            <b>Lists</b>
          </div>
          {picker}
        </div>
        <div className="v-desk-card">{beside}</div>
        <div className="v-desk-card">
          <Spending db={db} version={version + local} onChanged={changed} />
        </div>
      </section>
    );
  if (!wide)
    return (
      <section aria-label="Shopping lists" ref={ref}>
        {open ? <ListView db={db} list={open} version={version + local} onBack={() => setOpen(null)} onChanged={changed} /> : picker}
      </section>
    );
  return (
    <section aria-label="Shopping lists" ref={ref} className="v-cols v-cols-side">
      <div className="v-col">{picker}</div>
      <div className="v-col">{beside}</div>
    </section>
  );
}

function ListView({ db, list, version, onBack, onChanged }: { db: SqlDriver; list: ShoppingList; version: number; onBack: () => void; onChanged: () => void }) {
  const say = useSay();
  const [id, setId] = useState(list.id);
  const [name, setName] = useState(list.name);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [text, setText] = useState("");
  const [paying, setPaying] = useState(false);
  const [local, setLocal] = useState(0);
  const load = useCallback(() => void listItems(db, id).then(setItems), [db, id]);
  useEffect(load, [load, version, local]);
  const changed = () => {
    setLocal((n) => n + 1);
    onChanged();
  };
  const bought = items.filter((i) => i.checked).length;
  const [naming, setNaming] = useState(false);
  const [editing, setEditing] = useState(false);
  const saveName = async () => {
    setNaming(false);
    if (name.trim() && name !== list.name) {
      setId(await renameList(db, id, name));
      onChanged();
    }
  };
  return (
    <section aria-label={name}>
      <div className="v-head v-list-head">
        <button type="button" className="v-icon-btn v-back-list" aria-label="Back to the lists" onClick={onBack} style={{ marginLeft: -10 }}>
          {Svg.back}
        </button>
        {naming ? (
          <input
            className="v-input"
            aria-label="List name"
            autoFocus
            value={name}
            style={{ margin: 0, fontWeight: 600, fontSize: 17 }}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void saveName()}
            onKeyDown={(e) => e.key === "Enter" && void saveName()}
          />
        ) : (
          <b style={{ flex: 1, fontSize: 17 }}>{name}</b>
        )}
        {!naming && (
          <button type="button" className="v-icon-btn" aria-label="Change the list's name" onClick={() => setNaming(true)} style={{ marginRight: -10 }}>
            {Svg.pencil}
          </button>
        )}
      </div>
      <div className="v-tobuy">
        <span>
          <span className="v-big">{items.length - bought}</span> to buy
        </span>
        <button type="button" className="v-link" style={{ fontWeight: 600 }} onClick={() => setEditing(!editing)}>
          {editing ? "Done" : "Edit"}
        </button>
      </div>
      <ul className="v-list">
        {items.map((i) => (
          <li key={i.id} className="v-shop-row">
            <button
              type="button"
              className="v-shop-item"
              aria-pressed={i.checked}
              onClick={async () => {
                await setShoppingChecked(db, i.id, !i.checked);
                changed();
              }}
            >
              <span className={`v-check${i.checked ? " v-on" : ""}`} aria-hidden>
                {i.checked && Svg.tick}
              </span>
              <span className={i.checked ? "v-strike" : undefined}>{i.name}</span>
              <span className="v-muted v-small">{formatQuantity(i.quantity, i.unit)}</span>
            </button>
            {editing && (
              <button
                type="button"
                className="v-link"
                style={{ color: "var(--v-danger)", fontWeight: 600 }}
                aria-label={`Remove ${i.name}`}
                onClick={async () => {
                  await removeShoppingItem(db, i.id);
                  changed();
                  say(`${i.name} removed`);
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        style={{ display: "flex", gap: 8, margin: "12px 0" }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await addToList(db, id, { name: text.trim(), quantity: null, unit: null });
          setText("");
          changed();
        }}
      >
        <input
          className="v-input"
          style={{ margin: 0 }}
          aria-label="Add to the list"
          placeholder="Add an item"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="v-btn-2">
          Add
        </button>
      </form>
      <button type="button" className="v-btn v-wide" disabled={bought === 0} onClick={() => setPaying(true)}>
        Checkout{bought ? `, ${bought} ${bought === 1 ? "item" : "items"}` : ""}
      </button>
      <button
        type="button"
        className="v-link"
        style={{ color: "var(--v-danger)", fontWeight: 600, minHeight: 44, marginTop: 8 }}
        onClick={async () => {
          const ids = await deleteList(db, id);
          onChanged();
          onBack();
          say("List deleted", async () => {
            await restoreList(db, id, ids);
            onChanged();
          });
        }}
      >
        Delete the list
      </button>
      {paying && (
        <CheckoutSheet
          db={db}
          left={items.length - bought}
          onClose={() => setPaying(false)}
          onPay={async (shop, amount, del) => {
            const r = await checkout(db, { listId: id, shop, amount, timeZone: timeZone(), deleteList: del });
            setPaying(false);
            onChanged();
            if (r.listDeleted || items.length === bought) onBack();
            else changed();
            say(`Saved, ${amount === null ? "" : `€${amount.toFixed(2)} `}at ${shop}`, async () => {
              await undoCheckout(db, r, id);
              onChanged();
            });
          }}
        />
      )}
    </section>
  );
}

function CheckoutSheet({
  db,
  left,
  onPay,
  onClose,
}: {
  db: SqlDriver;
  left: number;
  onPay: (shop: string, amount: number | null, del: boolean) => void;
  onClose: () => void;
}) {
  const [shops, setShops] = useState<string[]>([]);
  const [shop, setShop] = useState("");
  const [amount, setAmount] = useState("");
  const [del, setDel] = useState(true);
  useEffect(() => {
    void knownShops(db).then((s) => {
      setShops(s);
      if (s[0]) setShop(s[0]);
    });
  }, [db]);
  const v = amount.trim() ? Number(amount.replace(",", ".")) : null;
  return (
    <Sheet title="Checkout" onClose={onClose}>
      <label className="v-field">
        Shop
        <input value={shop} onChange={(e) => setShop(e.target.value)} list="v-shops" />
        <datalist id="v-shops">
          {shops.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>
      <label className="v-field">
        Total on the receipt, €
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {left > 0 && (
        <div className="v-switch-row" style={{ marginTop: 10 }}>
          <span>
            Delete the list after
            <span className="v-muted v-small" style={{ display: "block" }}>
              {left} {left === 1 ? "item" : "items"} not bought
            </span>
          </span>
          <Toggle on={del} onChange={setDel} label="Delete the list after" />
        </div>
      )}
      <button
        type="button"
        className="v-btn v-wide"
        style={{ marginTop: 16 }}
        disabled={!shop.trim() || v === null || !(v > 0)}
        onClick={() => onPay(shop.trim(), v, del)}
      >
        Save
      </button>
    </Sheet>
  );
}

const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

/**
 * What groceries cost (canvas, boards PrepShop and PrepHist): the year's total and trips, a bar per
 * month (tap one for its own total and trips), then the trips, each opening ready to change.
 */
function Spending({ db, version, onChanged }: { db: SqlDriver; version: number; onChanged: () => void }) {
  const say = useSay();
  const year = today().slice(0, 4);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [cur, setCur] = useState("EUR");
  const [month, setMonth] = useState<string | null>(null);
  const [open, setOpen] = useState<Trip | null>(null);
  const [local, setLocal] = useState(0);
  useEffect(() => {
    void listTrips(db, `${year}-01-01`, `${year}-12-31`).then(setTrips);
    void getCurrency(db).then(setCur);
  }, [db, year, version, local]);
  const byMonth = MONTH_LETTERS.map((_, i) => trips.filter((t) => Number(t.day.slice(5, 7)) === i + 1));
  const top = Math.max(1, ...byMonth.map((m) => m.reduce((a, t) => a + t.amount, 0)));
  const shown = month ? trips.filter((t) => t.day.startsWith(month)) : trips;
  const total = shown.reduce((a, t) => a + t.amount, 0);
  const done = () => (setLocal((n) => n + 1), onChanged());
  if (trips.length === 0) return null;
  return (
    <section aria-label="What you spent" className="v-section" style={{ marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="v-big">{money(total, cur)}</span>
        <span className="v-muted">
          {shown.length} {shown.length === 1 ? "trip" : "trips"} in {month ? fmtMonth(month).split(" ")[0].slice(0, 3) : year}
        </span>
      </div>
      <div className="v-month-bars" role="group" aria-label="A bar per month">
        {byMonth.map((m, i) => {
          const key = `${year}-${String(i + 1).padStart(2, "0")}`;
          const sum = m.reduce((a, t) => a + t.amount, 0);
          const on = month === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              aria-label={`${fmtMonth(key)}: ${money(sum, cur)}`}
              disabled={sum === 0}
              onClick={() => setMonth(on ? null : key)}
            >
              <span className="v-month-val">{sum > 0 ? Math.round(sum) : ""}</span>
              <span className="v-month-bar" style={{ height: `${(sum / top) * 56}px`, opacity: month && !on ? 0.35 : 1 }} />
              <span className="v-muted">{MONTH_LETTERS[i]}</span>
            </button>
          );
        })}
      </div>
      <ul className="v-list">
        {shown.map((t) => (
          <li key={t.id}>
            <button type="button" className="v-trip" onClick={() => setOpen(t)}>
              <span>
                {t.shop}
                <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                  {fmtWeekday(t.day)} {fmtDM(t.day)}
                </span>
              </span>
              <b>{money(t.amount, cur)}</b>
              <span className="v-chev">{Svg.chev}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <TripSheet
          db={db}
          trip={open}
          onClose={() => setOpen(null)}
          onSave={async (shop, amount) => {
            const before = { shop: open.shop, amount: open.amount };
            await updateTrip(db, open.id, { shop, amount });
            setOpen(null);
            done();
            say("Corrected", async () => {
              await updateTrip(db, open.id, before);
              done();
            });
          }}
          onRemove={async () => {
            await deleteTrip(db, open.id);
            setOpen(null);
            done();
            say("Removed", async () => {
              await restoreTrip(db, open.id);
              done();
            });
          }}
        />
      )}
    </section>
  );
}

function TripSheet({
  db,
  trip,
  onSave,
  onRemove,
  onClose,
}: {
  db: SqlDriver;
  trip: Trip;
  onSave: (shop: string, amount: number) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [shop, setShop] = useState(trip.shop);
  const [amount, setAmount] = useState(String(trip.amount));
  const [items, setItems] = useState<TripItem[]>([]);
  useEffect(() => {
    void tripItems(db, trip.id).then(setItems);
  }, [db, trip.id]);
  const v = Number(amount.replace(",", "."));
  return (
    <Sheet title={`${fmtWeekday(trip.day)} ${fmtDM(trip.day)}`} onClose={onClose}>
      <div className="v-add-form">
        <label className="v-add-field" style={{ gridColumn: "span 4" }}>
          Shop
          <input value={shop} onChange={(e) => setShop(e.target.value)} />
        </label>
        <label className="v-add-field" style={{ gridColumn: "span 2" }}>
          Total, €
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
      </div>
      {items.length > 0 && (
        <p className="v-muted v-small" style={{ marginTop: 12 }}>
          {items.map((i) => i.name).join(", ")}
        </p>
      )}
      <button type="button" className="v-btn v-wide" style={{ marginTop: 14 }} disabled={!shop.trim() || !(v >= 0)} onClick={() => onSave(shop.trim(), v)}>
        Save
      </button>
      <button type="button" className="v-btn-2 v-wide" style={{ marginTop: 10 }} onClick={onRemove}>
        Remove
      </button>
      {items.length === 0 && (
        <p className="v-muted v-small" style={{ marginTop: 10 }}>
          What you bought is saved from now on. This trip only has the total.
        </p>
      )}
    </Sheet>
  );
}
