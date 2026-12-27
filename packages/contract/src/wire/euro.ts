import { type Cents, Euro, EuroParseError, roundHalfAway } from '@penni/euro';

/** Canonical wire money: integer cents -> "N.NN" (verbatim Euro.toString / euro.cpp:48-59). */
export function centsToWire(c: Cents): string {
  return Euro.toString(c);
}

/**
 * Pyynnön rahamäärä sentteinä. Hyväksyy muodon "N.NN", desimaalipilkun ja raakaluvun (vanhat
 * euroina kulkevat doublet, qRound64(toDouble()*100)); tyhjä/null/undefined/0 -> 0. Summa, jonka
 * senttimäärä ei ole tarkka kokonaisluku (myös NaN/Infinity), heittää EuroParseErrorin.
 */
export function tarkkaWireToCents(v: string | number | null | undefined): Cents {
  if (v === null || v === undefined || v === '') return Euro.fromCents(0);
  if (typeof v === 'number') {
    const sentit = roundHalfAway(v * 100);
    if (!Number.isFinite(v) || !Number.isSafeInteger(sentit)) throw new EuroParseError(String(v));
    return Euro.fromCents(sentit);
  }
  return Euro.fromString(v);
}

/**
 * Decode wire money like tarkkaWireToCents, but never throw: a book may already hold an amount
 * that is out of range, and one such voucher must not keep the whole list from opening. The amount
 * keeps its magnitude (or is NaN) and is never a safe integer, so it cannot be mistaken for an
 * exact one: request bodies are checked in the schema (onTarkkaRaha) and postings by `tarkasta`
 * (SUMMAVIRHE), which keep it from being saved again.
 */
export function wireToCents(v: string | number | null | undefined): Cents {
  try {
    return tarkkaWireToCents(v);
  } catch {
    const sentit = roundHalfAway(Number.parseFloat(String(v)) * 100);
    return (Number.isSafeInteger(sentit) ? Number.NaN : sentit) as Cents;
  }
}

/** A VAT percent as the legacy 2-decimal wire string (mirrors QString::number(d,'f',2)). */
export function prosenttiToWire(p: number): string {
  return p.toFixed(2);
}
