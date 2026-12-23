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
import { deleteTrip, knownShops, listTrips, monthRange, restoreTrip, type Trip } from "../../domain/mealprep/spending";
import { getCurrency } from "../../domain/alcohol/alcohol";
import { timeZone, today } from "../../ui/common";
import { fmtDM, fmtMonth, Sheet, Svg, Toggle, useSay } from "../../ui/kit";
import { useWide } from "../../ui/wide";

/**
 * Shopping (2.0): several named lists, each opened to tick what is bought, then Checkout: the shop
 * and the total. Checkout deletes the list by default; only when something is left unticked does a
 * switch "Delete the list after" appear, and off keeps what is left. History lists the trips month
 * by month, each opening ready to change.
 */

const money = (n: number, cur: string) => n.toLocaleString("en-GB", { style: "currency", currency: cur });

export function ShoppingLists({ db, version, onChanged }: { db: SqlDriver; version: number; onChanged: () => void }) {
  const say = useSay();
  const [lists, setLists] = useState<ShoppingList[] | null>(null);
  const [open, setOpen] = useState<ShoppingList | null>(null);
  const [history, setHistory] = useState(false);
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
  const shown = open ?? (history || !lists ? null : (lists.find((l) => l.open > 0) ?? lists[0] ?? null));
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
            aria-current={wide && shown?.id === l.id && !history ? "true" : undefined}
            onClick={() => (setHistory(false), setOpen(l))}
          >
            <span className="v-grow">
              <b>{l.name}</b>
            </span>
            <span className="v-muted">{l.open ? `${l.open} to buy` : "All bought"}</span>
            <span className="v-chev">{Svg.chev}</span>
          </button>
        ))
      )}
      <div className="v-btns">
        <button
          type="button"
          className="v-btn-2"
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
        <button type="button" className="v-btn-2" aria-pressed={wide ? history : undefined} onClick={() => (setOpen(null), setHistory(true))}>
          History
        </button>
      </div>
    </>
  );
  if (!wide)
    return (
      <section aria-label="Shopping lists" ref={ref}>
        {open ? (
          <ListView db={db} list={open} version={version + local} onBack={() => setOpen(null)} onChanged={changed} />
        ) : history ? (
          <History db={db} version={version + local} onBack={() => setHistory(false)} onChanged={changed} />
        ) : (
          picker
        )}
      </section>
    );
  return (
    <section aria-label="Shopping lists" ref={ref} className="v-cols v-cols-side">
      <div className="v-col">{picker}</div>
      <div className="v-col">
        {history ? (
          <History db={db} version={version + local} onBack={() => setHistory(false)} onChanged={changed} />
        ) : shown ? (
          <ListView key={shown.id ?? "old"} db={db} list={shown} version={version + local} onBack={() => setOpen(null)} onChanged={changed} />
        ) : (
          <p className="v-empty">Pick a list, or start one.</p>
        )}
      </div>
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
  return (
    <section aria-label={name}>
      <div className="v-head" style={{ marginTop: 8 }}>
        <button type="button" className="v-icon-btn v-back-list" aria-label="Back to the lists" onClick={onBack} style={{ marginLeft: -10 }}>
          {Svg.back}
        </button>
        <input
          className="v-input"
          aria-label="List name"
          value={name}
          style={{ margin: 0, fontWeight: 700, fontSize: 18, border: 0, padding: 0 }}
          onChange={(e) => setName(e.target.value)}
          onBlur={async () => {
            if (name.trim() && name !== list.name) {
              setId(await renameList(db, id, name));
              onChanged();
            }
          }}
        />
        <button
          type="button"
          className="v-link"
          style={{ color: "var(--v-danger)" }}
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
          Delete
        </button>
      </div>
      <form
        style={{ display: "flex", gap: 8, margin: "8px 0 12px" }}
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
        <button type="submit" className="v-btn">
          Add
        </button>
      </form>
      <ul className="v-list">
        {items.map((i) => (
          <li key={i.id} style={{ display: "flex", alignItems: "center" }}>
            <button
              type="button"
              className="v-list-btn"
              style={{ gridTemplateColumns: "36px minmax(0,1fr) auto" }}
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
            <button
              type="button"
              className="v-icon-btn"
              aria-label={`Remove ${i.name}`}
              onClick={async () => {
                await removeShoppingItem(db, i.id);
                changed();
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="v-btn v-wide" style={{ marginTop: 16 }} disabled={bought === 0} onClick={() => setPaying(true)}>
        Checkout{bought ? `, ${bought} bought` : ""}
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
            say("Saved", async () => {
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
        Total
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {left > 0 && (
        <div className="v-switch-row" style={{ marginTop: 10 }}>
          <span>
            Delete the list after
            <span className="v-muted v-small" style={{ display: "block" }}>
              {del ? `The ${left} not bought go too` : `Keeps the ${left} not bought`}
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

const addMonth = (m: string, n: number) => {
  const d = new Date(`${m}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

function History({ db, version, onBack, onChanged }: { db: SqlDriver; version: number; onBack: () => void; onChanged: () => void }) {
  const say = useSay();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [trips, setTrips] = useState<Trip[]>([]);
  const [cur, setCur] = useState("EUR");
  const [open, setOpen] = useState<Trip | null>(null);
  const [local, setLocal] = useState(0);
  useEffect(() => {
    const r = monthRange(month);
    void listTrips(db, r.from, r.to).then(setTrips);
    void getCurrency(db).then(setCur);
  }, [db, month, version, local]);
  const total = trips.reduce((s, t) => s + t.amount, 0);
  return (
    <section aria-label="History">
      <div className="v-cal-head">
        <button type="button" className="v-icon-btn v-back-list" aria-label="Back to the lists" onClick={onBack} style={{ marginLeft: -10 }}>
          {Svg.back}
        </button>
        <b style={{ flex: 1 }}>History</b>
      </div>
      <div className="v-cal-head">
        <button type="button" className="v-icon-btn" aria-label="Previous month" onClick={() => setMonth(addMonth(month, -1))}>
          {Svg.back}
        </button>
        <span>
          {fmtMonth(month)} · {money(total, cur)}
        </span>
        <button
          type="button"
          className="v-icon-btn"
          aria-label="Next month"
          disabled={month >= today().slice(0, 7)}
          onClick={() => setMonth(addMonth(month, 1))}
        >
          {Svg.next}
        </button>
      </div>
      {trips.length === 0 ? (
        <p className="v-empty">No shopping this month.</p>
      ) : (
        <ul className="v-list">
          {trips.map((t) => (
            <li key={t.id}>
              <button type="button" className="v-list-btn" onClick={() => setOpen(t)}>
                <span className="v-muted v-small">{fmtDM(t.day)}</span>
                <span>{t.shop}</span>
                <b>{money(t.amount, cur)}</b>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <TripSheet
          db={db}
          trip={open}
          onClose={() => setOpen(null)}
          onSave={async (shop, amount) => {
            const before = { shop: open.shop, amount: open.amount };
            await updateTrip(db, open.id, { shop, amount });
            setOpen(null);
            setLocal((n) => n + 1);
            onChanged();
            say("Saved", async () => {
              await updateTrip(db, open.id, before);
              setLocal((n) => n + 1);
              onChanged();
            });
          }}
          onRemove={async () => {
            await deleteTrip(db, open.id);
            setOpen(null);
            setLocal((n) => n + 1);
            onChanged();
            say("Removed", async () => {
              await restoreTrip(db, open.id);
              setLocal((n) => n + 1);
              onChanged();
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
    <Sheet title={fmtDM(trip.day)} onClose={onClose}>
      <label className="v-field">
        Shop
        <input value={shop} onChange={(e) => setShop(e.target.value)} />
      </label>
      <label className="v-field">
        Total
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {items.length > 0 && (
        <p className="v-muted v-small" style={{ marginTop: 12 }}>
          {items.map((i) => i.name).join(", ")}
        </p>
      )}
      <div className="v-btns">
        <button type="button" className="v-btn-2 v-danger" onClick={onRemove}>
          Remove
        </button>
        <button type="button" className="v-btn" disabled={!shop.trim() || !(v >= 0)} onClick={() => onSave(shop.trim(), v)}>
          Save
        </button>
      </div>
    </Sheet>
  );
}
