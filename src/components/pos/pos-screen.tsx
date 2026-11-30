"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ulid } from "ulid";
import Link from "next/link";
import { ArrowLeft, HelpCircle, PauseCircle, PlayCircle } from "lucide-react";
import {
  useBillStore,
  linesFromHeld,
  serviceLinesFromHeld,
} from "@/stores/bill-store";
import { counterTotals } from "@/lib/discount";
import {
  linePreview,
  lineAmountPaisa,
  serviceLineAmountPaisa,
  unitByLevel,
} from "@/lib/bill-calc";
import { change } from "@/lib/money";
import { batchesForPrint } from "@/lib/print-batches";
import type {
  PosItem,
  PosService,
  PosDoctor,
  PosLabPartner,
  PosRack,
  PosFloor,
  OutboxBill,
  HeldBill,
} from "@/lib/pos-types";
import type { PrintBatchLine, PrintBill, PrintLine } from "@/lib/print-types";
import {
  getCachedItems,
  getCachedServices,
  getCachedDoctors,
  getCachedLabPartners,
  getCachedRacks,
  getCachedFloor,
  syncCatalog,
  syncPatients,
  applyLocalAllocation,
} from "@/offline/catalog-cache";
import { enqueueBill, flushOutbox, sendBillNow, startOutboxLoop } from "@/offline/outbox";
import { formatDocNo } from "@/lib/invoice-number";
import { bsTextNumeric, time12 } from "@/lib/print-format";
import { advanceAgainst } from "@/lib/prebooking-format";
import { formatPaisa } from "@/lib/money";
import { mintReportToken, reportUrl } from "@/lib/lab-token";
import { holdBill, listHeld, resumeHeld, MAX_HELD } from "@/offline/held";
import { SearchBox, type SearchBoxHandle } from "@/components/pos/search-box";
import { BillTable, type PosConfig } from "@/components/pos/bill-table";
import { PaymentPane, type PaymentPaneHandle } from "@/components/pos/payment-pane";
import { BatchPicker } from "@/components/pos/batch-picker";
import { ServiceLines } from "@/components/pos/service-lines";
import { ReferredBy } from "@/components/pos/referred-by";
import { PatientBar } from "@/components/pos/patient-bar";
import { UnitPanel } from "@/components/pos/unit-panel";
import { ShortcutSheet } from "@/components/pos/shortcut-sheet";
import { Wordmark } from "@/components/ui/wordmark";
import { StatusChip } from "@/components/pos/status-chip";
import { StuckQueue } from "@/components/pos/stuck-queue";
import { InvoiceA4 } from "@/components/print/invoice-a4";
import { useToast } from "@/components/ui/toast";
import { strings, npLabels } from "@/lib/strings";

const GENDER_LABEL: Record<string, string> = { m: "Male", f: "Female", o: "Other" };

export function PosScreen({ config }: { config: PosConfig }) {
  const toast = useToast();
  const [items, setItems] = useState<PosItem[]>([]);
  const [services, setServices] = useState<PosService[]>([]);
  // false until the first catalog download has finished (or failed)
  const [catalogFetched, setCatalogFetched] = useState(false);
  const [doctors, setDoctors] = useState<PosDoctor[]>([]);
  const [partners, setPartners] = useState<PosLabPartner[]>([]);
  const [racks, setRacks] = useState<PosRack[]>([]);
  const [floor, setFloor] = useState<PosFloor | null>(null);
  // bumped when `P` is pressed, so the patient bar knows to open itself
  const [patientOpenSignal, setPatientOpenSignal] = useState(0);
  const [held, setHeld] = useState<HeldBill[]>([]);
  const [batchLineId, setBatchLineId] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showHeld, setShowHeld] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printBill, setPrintBill] = useState<PrintBill | null>(null);
  const [stamp, setStamp] = useState(false);
  const [lang, setLang] = useState<"en" | "np">("en");

  const searchRef = useRef<SearchBoxHandle>(null);
  const savingRef = useRef(false);
  const paymentRef = useRef<PaymentPaneHandle>(null);

  const store = useBillStore();

  const refreshItems = useCallback(async () => {
    setItems(await getCachedItems());
    setServices(await getCachedServices());
    setDoctors(await getCachedDoctors());
    setPartners(await getCachedLabPartners());
    setRacks(await getCachedRacks());
    setFloor(await getCachedFloor());
  }, []);

  const refreshHeld = useCallback(async () => {
    setHeld(await listHeld());
  }, []);

  // initial load: show the catalog this computer already keeps straight away,
  // then download the latest and show that. Waiting for the download first
  // left the search finding nothing for the first few seconds after opening.
  useEffect(() => {
    (async () => {
      await refreshItems();
      await refreshHeld();
      if (await syncCatalog()) await refreshItems();
      setCatalogFetched(true);
      // The recent-patients slice, so the patient bar can find somebody with
      // the connection down. Failing is fine — the counter keeps what it has.
      await syncPatients();
    })();
    const saved = localStorage.getItem("pos-lang");
    if (saved === "np" || saved === "en") setLang(saved);
    const stop = startOutboxLoop();
    return stop;
  }, [refreshItems, refreshHeld]);

  // Opened from Pre-Booking → Issue bill: the booking goes on the counter once
  // the catalogue is here — its tests or services, its patient if registered,
  // and the advance it holds (0031). Once only; a bill already on the counter
  // is left alone.
  const prebookingApplied = useRef(false);
  useEffect(() => {
    const pb = config.prebooking;
    if (!pb || prebookingApplied.current || services.length === 0) return;
    prebookingApplied.current = true;
    const st = useBillStore.getState();
    if (st.lines.length > 0 || st.serviceLines.length > 0) {
      toast.error("Finish or hold the bill on the counter, then issue the booking again.");
      return;
    }
    st.setPrebooking({ id: pb.id, name: pb.name, advancePaisa: pb.advancePaisa, receiptLabels: pb.receiptLabels });
    if (pb.patient) st.setPatient(pb.patient);
    else st.setPatientName(pb.name);
    const byId = new Map(services.map((x) => [x.id, x]));
    const missing: string[] = [];
    for (const id of pb.serviceIds) {
      const svc = byId.get(id);
      if (svc) st.addService(svc);
      else missing.push(id);
    }
    if (missing.length > 0) toast.error("Something booked is no longer billed here. Add it again from the search.");
    if (!pb.patient) setPatientOpenSignal((n) => n + 1);
  }, [config.prebooking, services, toast]);

  // re-sync the catalog when the tab regains focus (catch stock changes)
  useEffect(() => {
    const onFocus = () => void (async () => {
      if (await syncCatalog()) await refreshItems();
      await syncPatients();
    })();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshItems]);

  function toggleLang() {
    setLang((l) => {
      const next = l === "en" ? "np" : "en";
      localStorage.setItem("pos-lang", next);
      return next;
    });
  }

  const addItem = useCallback((item: PosItem) => {
    useBillStore.getState().addItem(item);
  }, []);

  /**
   * Adding a service also asks the server what it should cost for this
   * patient: only the server knows when they last saw this doctor. The line
   * goes on the bill immediately at the full rate and is corrected a moment
   * later, so a slow answer never blocks the counter.
   *
   * If the call fails — the connection is down — the full rate stands and the
   * line says so, rather than the counter guessing at a discount.
   */
  const addService = useCallback(async (service: PosService) => {
    useBillStore.getState().addService(service);
    // Read the state again: the line we just added does not exist in the
    // snapshot taken before the call.
    const after = useBillStore.getState();
    const line = after.serviceLines.at(-1);
    const patient = after.patient;
    if (!line || !patient) return;
    if (!service.isConsultation || service.followupDays <= 0) return;

    try {
      const params = new URLSearchParams({
        serviceId: service.id,
        patientId: patient.id,
        dateAd: config.todayIso,
      });
      if (line.doctorId) params.set("doctorId", line.doctorId);
      const res = await fetch(`/api/followup?${params}`, { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as {
        ok: boolean;
        applied: boolean;
        ratePaisa: number;
        note: string;
      };
      if (!body.ok || !body.applied) return;
      useBillStore.getState().applyFollowup(line.lineId, {
        ratePaisa: body.ratePaisa,
        applied: true,
        note: body.note,
      });
    } catch {
      // Offline: the full rate stands. The server records what was actually
      // charged rather than silently rewriting the printed total.
    }
  }, [config.todayIso]);

  const doSave = useCallback(async () => {
    // F9 pressed twice, or Enter held down in the amount box, must not make
    // two bills. The state flag is too slow for that: both presses read it
    // before React has re-rendered.
    if (savingRef.current) return;
    const s = useBillStore.getState();
    if (s.lines.length === 0 && s.serviceLines.length === 0) return;

    // A service belongs to somebody. A medicine-only bill may stay anonymous.
    if (s.serviceLines.length > 0 && !s.patient) {
      toast.error("Say who this bill is for. It has a service on it.");
      setPatientOpenSignal((n) => n + 1);
      return;
    }

    // The same figures the payment panel is showing, discount worked out the
    // same way — rupees as typed, or a percentage of the bill as it is now.
    const totals = counterTotals(
      s.lines,
      s.serviceLines,
      {
        mode: s.billDiscountMode,
        amountPaisa: s.billDiscountPaisa,
        percent: s.billDiscountPercent,
        method: config.percentDiscountMethod,
      },
      {
        vatRegistered: config.vatRegistered,
        roundingOn: config.roundingOn,
      },
    );

    // Money owed has to be owed by somebody who can be found again. With
    // patients switched on that is a registered patient, exactly as for a
    // service; without them, the name typed on the bill.
    const onDues = s.paymentMethod === "credit";
    if (onDues) {
      if (config.clinicOn && !s.patient) {
        toast.error("Say who owes this bill: attach the patient.");
        setPatientOpenSignal((n) => n + 1);
        return;
      }
      if (!config.clinicOn && s.patientName.trim() === "") {
        toast.error("Enter the name of whoever owes this bill.");
        return;
      }
    }
    // A pre-booking's advance comes off what is paid now (0031); the server
    // works it out again from the booking itself.
    const adv = advanceAgainst(totals.totalPaisa, s.prebooking?.advancePaisa ?? 0);
    if (onDues && adv.toPayPaisa > 0 && s.paidNowPaisa >= adv.toPayPaisa) {
      toast.error("That pays the whole bill. Choose Cash or QR instead.");
      return;
    }
    const paidNowPaisa = onDues
      ? Math.min(s.paidNowPaisa, adv.toPayPaisa)
      : adv.toPayPaisa;
    const duePaisa = onDues ? adv.toPayPaisa - paidNowPaisa : 0;
    // A service that needs a doctor, or goes to an outside laboratory, cannot
    // be saved half-answered.
    const svcById = new Map(services.map((x) => [x.id, x]));
    for (const line of s.serviceLines) {
      const svc = svcById.get(line.serviceId);
      if (svc?.doctorRequired && !line.doctorId) {
        toast.error(`Choose the doctor for ${line.name}.`);
        return;
      }
      if (svc?.outsourced && !line.labPartnerId) {
        toast.error(`Choose which laboratory ${line.name} goes to.`);
        return;
      }
    }

    // A medicine the shop has never priced can go on a bill, and what is typed
    // becomes its price (D-105). What it cannot do is go on at nothing: a Rs 0
    // line is a real bill with a real hole in it, and it would set the price
    // to zero for good.
    const unpriced = s.lines.filter((l) => l.ratePaisa <= 0);
    if (unpriced.length > 0) {
      const names = Array.from(
        new Set(unpriced.map((l) => l.item.brandName)),
      ).join(", ");
      toast.error(
        unpriced.length === 1
          ? `Enter the price for ${names}. It has never been sold before, so this price becomes its price.`
          : `Enter a price for: ${names}.`,
      );
      return;
    }

    const hasControlled = s.lines.some((l) => l.item.controlledFlag);
    if (hasControlled && s.patientName.trim() === "") {
      toast.error("Enter the patient name for the prescription item.");
      return;
    }
    // Hard block: never sell more than the on-hand, non-expired stock.
    const short = s.lines.filter(
      (l) => linePreview(l, config.todayIso).shortfallBaseQty > 0,
    );
    if (short.length > 0) {
      const names = Array.from(
        new Set(short.map((l) => l.item.brandName)),
      ).join(", ");
      toast.error(
        `Not enough stock to sell: ${names}. Lower the quantity or add stock first.`,
      );
      return;
    }
    // Batch number and expiry are mandatory on a medicine bill (D-141). The
    // stock check above means every line draws on batches; this makes sure
    // each of them prints with both, rather than a bill going out with "—".
    const printedBatches = new Map<string, PrintBatchLine[]>();
    const unprintable: string[] = [];
    for (const line of s.lines) {
      const batches = batchesForPrint(
        linePreview(line, config.todayIso).allocations,
        line.item.batches,
      );
      if (batches) printedBatches.set(line.lineId, batches);
      else unprintable.push(line.item.brandName);
    }
    if (unprintable.length > 0) {
      const names = Array.from(new Set(unprintable)).join(", ");
      toast.error(
        `The batch number or expiry for ${names} is missing, and a medicine bill must show both. Reload this page; if it still says this, check that medicine's batch under Stock.`,
      );
      return;
    }
    savingRef.current = true;
    setSaving(true);
    const id = ulid();
    const nowIso = new Date().toISOString();

    // Build outbox payload + print lines from the shared FEFO preview.
    const outboxLines: OutboxBill["lines"] = [];
    const printLines: PrintLine[] = [];
    for (const line of s.lines) {
      const preview = linePreview(line, config.todayIso);
      outboxLines.push({
        id: line.lineId,
        itemId: line.item.id,
        unitLevel: line.unitLevel,
        qty: line.qty,
        ratePaisa: line.ratePaisa,
        rateOverridden: line.rateOverridden,
        discountPaisa: line.discountPaisa,
        overrideBatchId: line.overrideBatchId,
      });
      const unit = unitByLevel(line.item, line.unitLevel);
      printLines.push({
        name: line.item.brandName,
        genericName: line.item.genericName,
        controlled: line.item.controlledFlag,
        qty: line.qty,
        unitName: unit?.name ?? "",
        ratePaisa: line.ratePaisa,
        discountPaisa: line.discountPaisa,
        amountPaisa: lineAmountPaisa(line),
        rateOverridden: line.rateOverridden,
        batches: printedBatches.get(line.lineId)!,
      });
      // optimistic local stock decrement
      await applyLocalAllocation(line.item.id, preview.allocations);
    }

    // A bill with an in-house lab test carries the code for its report QR,
    // made here so the QR prints even with no connection (Lab.md).
    const hasLabTest = s.serviceLines.some((l) => services.find((x) => x.id === l.serviceId)?.isLabTest);
    const labReportToken = hasLabTest ? mintReportToken() : undefined;
    let labReport: PrintBill["labReport"] = null;
    if (labReportToken) {
      const url = reportUrl(config.publicOrigin || window.location.origin, labReportToken);
      let qrDataUrl = "";
      try {
        const QR = (await import("qrcode")).default;
        qrDataUrl = await QR.toDataURL(url, { width: 140, margin: 1 });
      } catch {
        // the address still prints in words under where the QR would be
      }
      labReport = { url, qrDataUrl };
    }

    const outbox: OutboxBill = {
      id,
      dateBs: config.todayBsText,
      dateAd: config.todayIso,
      patientName: s.patientName,
      paymentMethod: s.paymentMethod,
      tenderedPaisa: s.tenderedPaisa,
      // Always sent on a bill on dues, 0 included: its presence is how the
      // server knows this counter asked who owes it (see ingestBill).
      paidNowPaisa: onDues ? paidNowPaisa : undefined,
      paidNowMethod: onDues ? s.paidNowMethod : undefined,
      // Always rupees on the way out: a percentage is resolved here, against
      // the bill the patient was shown.
      billDiscountPaisa: totals.billDiscountPaisa,
      lines: outboxLines,
      serviceLines: s.serviceLines.map((l) => ({
        id: l.lineId,
        serviceId: l.serviceId,
        qty: l.qty,
        ratePaisa: l.ratePaisa,
        rateOverridden: l.rateOverridden,
        discountPaisa: l.discountPaisa,
        doctorId: l.doctorId,
        labPartnerId: l.labPartnerId,
        followupApplied: l.followupApplied,
      })),
      patientId: s.patient?.id,
      // Carried only when this person may not have reached the server yet, so
      // the bill can bring them with it (Architecture §2.1 Path B).
      patient: s.patient?.snapshot
        ? {
            id: s.patient.id,
            name: s.patient.name,
            sex: s.patient.sex,
            ageValue: s.patient.snapshot.ageValue,
            ageUnit: s.patient.snapshot.ageUnit,
            ageAsOfAd: config.todayIso,
            phone: s.patient.snapshot.phone,
            address: s.patient.snapshot.address,
          }
        : undefined,
      visitId: s.visitId ?? undefined,
      labReportToken,
      prebookingId: s.prebooking?.id,
      referredByDoctorId: s.referredByDoctorId ?? undefined,
      clientCreatedAt: nowIso,
      attempts: 0,
    };
    await enqueueBill(outbox);

    // The printed bill carries the number the server assigns, so send it now
    // and wait a little for the answer. Offline, or with no answer in time,
    // the slip prints with its own reference; the bill keeps its place in the
    // queue and gets its number when it goes (reprint it from Bills).
    const sent = navigator.onLine
      ? await Promise.race([
          sendBillNow(id),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
        ])
      : null;
    const numbered = sent?.ok && sent.invoiceNo != null;
    setPrintBill({
      company: config.company,
      invoiceLabel: numbered
        ? formatDocNo("SI", sent.fiscalLabel ?? "", sent.invoiceNo!)
        : `Slip ${id.slice(-6).toUpperCase()}`,
      provisional: !numbered,
      dateTime: `${bsTextNumeric(config.todayBsText)} / ${time12(new Date())}`,
      referredBy: s.referredByDoctorId
        ? doctors.find((d) => d.id === s.referredByDoctorId)?.name ?? ""
        : "",
      patientName: s.patientName,
      patient: s.patient
        ? {
            patientNo: s.patient.patientNo,
            name: s.patient.name,
            ageSex: [s.patient.ageShort, GENDER_LABEL[s.patient.sex] ?? ""].filter(Boolean).join(" / "),
          }
        : null,
      serviceLines: s.serviceLines.map((l) => ({
        name: l.name,
        qty: l.qty,
        ratePaisa: l.ratePaisa,
        discountPaisa: l.discountPaisa,
        amountPaisa: serviceLineAmountPaisa(l),
        rateOverridden: l.rateOverridden,
        followupNote: l.followupNote,
        includes: services.find((x) => x.id === l.serviceId)?.includes,
      })),
      lines: printLines,
      subtotalPaisa: totals.subtotalPaisa,
      billDiscountPaisa: totals.billDiscountPaisa,
      vatPaisa: totals.vatPaisa,
      totalPaisa: totals.totalPaisa,
      paymentMethod: s.paymentMethod,
      tenderedPaisa: s.tenderedPaisa,
      changePaisa: change(s.tenderedPaisa, adv.toPayPaisa),
      paidNowPaisa: onDues ? paidNowPaisa : undefined,
      paidNowMethod: onDues && paidNowPaisa > 0 ? s.paidNowMethod : undefined,
      duePaisa: onDues ? duePaisa : undefined,
      userName: config.userName,
      labReport,
      advance:
        s.prebooking && adv.usedPaisa > 0
          ? { usedPaisa: adv.usedPaisa, labels: s.prebooking.receiptLabels, handBackPaisa: adv.handBackPaisa }
          : null,
    });
    if (s.prebooking) {
      if (adv.handBackPaisa > 0) toast.success(`Hand back ${formatPaisa(adv.handBackPaisa)} from the advance.`);
      // the booking is billed: reloading the counter must not put it on again
      window.history.replaceState(null, "", "/billing");
    }

    // print on the next frame, then reset for the next customer
    requestAnimationFrame(() => {
      window.print();
    });

    setStamp(true);
    setTimeout(() => setStamp(false), 1000);

    store.reset();
    await refreshItems();
    savingRef.current = false;
    setSaving(false);
    searchRef.current?.focus();

    // try to sync right away (no-op when offline; retries in the loop)
    void flushOutbox();
  }, [config, store, toast, refreshItems, services, doctors]);

  /** The bill on the counter as a held bill, ready for the tray. */
  const heldFromCounter = useCallback((): HeldBill | null => {
    const s = useBillStore.getState();
    if (s.lines.length === 0 && s.serviceLines.length === 0) return null;
    return {
      id: ulid(),
      heldAt: new Date().toISOString(),
      patientName: s.patientName,
      patientId: s.patient?.id,
      attachedPatient: s.patient ?? undefined,
      // Carried only when this person may not have reached the server yet, so
      // the bill can bring them with it (Architecture §2.1 Path B).
      patient: s.patient?.snapshot
        ? {
            id: s.patient.id,
            name: s.patient.name,
            sex: s.patient.sex,
            ageValue: s.patient.snapshot.ageValue,
            ageUnit: s.patient.snapshot.ageUnit,
            ageAsOfAd: config.todayIso,
            phone: s.patient.snapshot.phone,
            address: s.patient.snapshot.address,
          }
        : undefined,
      visitId: s.visitId ?? undefined,
      referredByDoctorId: s.referredByDoctorId ?? undefined,
      serviceLines: s.serviceLines.map((l) => ({
        serviceId: l.serviceId,
        qty: l.qty,
        ratePaisa: l.ratePaisa,
        rateOverridden: l.rateOverridden,
        discountPaisa: l.discountPaisa,
        doctorId: l.doctorId,
        labPartnerId: l.labPartnerId,
        followupApplied: l.followupApplied,
        followupNote: l.followupNote,
      })),
      lines: s.lines.map((l) => ({
        itemId: l.item.id,
        unitLevel: l.unitLevel,
        qty: l.qty,
        ratePaisa: l.ratePaisa,
        rateOverridden: l.rateOverridden,
        discountPaisa: l.discountPaisa,
        overrideBatchId: l.overrideBatchId,
      })),
    };
  }, [config.todayIso]);

  /**
   * Park the bill on the counter. Returns whether the counter is now clear,
   * so starting a new bill can refuse rather than throw a bill away when the
   * tray is full.
   */
  const doHold = useCallback(
    async (message = "Bill held"): Promise<boolean> => {
      const bill = heldFromCounter();
      if (!bill) return true;
      const ok = await holdBill(bill);
      if (!ok) {
        toast.error(
          `You can hold up to ${MAX_HELD} bills. Finish or resume one first (F8).`,
        );
        return false;
      }
      useBillStore.getState().reset();
      await refreshHeld();
      toast.success(message);
      searchRef.current?.focus();
      return true;
    },
    [heldFromCounter, toast, refreshHeld],
  );

  /**
   * F2. A bill already on the counter is held, never thrown away: the key may
   * have been pressed by mistake, or the customer may come back.
   */
  const startNewBill = useCallback(async () => {
    setShowHeld(false);
    setBatchLineId(null);
    setShowShortcuts(false);
    const cleared = await doHold("The bill you were on is held. F8 brings it back.");
    if (!cleared) return;
    // An empty bill can still carry a patient or a typed name.
    useBillStore.getState().reset();
    searchRef.current?.focus();
  }, [doHold]);

  /**
   * Bring a held bill back. If another bill is on the counter the two swap
   * places, rather than the one on the counter being overwritten. The chosen
   * one leaves the tray first, so there is always room for the swap.
   */
  const doResume = useCallback(
    async (heldId: string) => {
      const current = heldFromCounter();
      const bill = await resumeHeld(heldId);
      if (!bill) return;
      if (current) await holdBill(current);

      const lines = linesFromHeld(bill.lines, items);
      const svc = serviceLinesFromHeld(bill.serviceLines ?? [], services);
      useBillStore.getState().loadHeld({
        lines,
        serviceLines: svc.lines,
        patient: bill.attachedPatient ?? null,
        patientName: bill.patientName,
        visitId: bill.visitId ?? null,
        referredByDoctorId: bill.referredByDoctorId ?? null,
      });
      await refreshHeld();
      setShowHeld(false);

      const lost = bill.lines.length - lines.length + svc.missing;
      if (lost > 0) {
        toast.error(
          `${lost} line${lost === 1 ? " is" : "s are"} no longer on the list and could not come back.`,
        );
      } else if (
        !bill.attachedPatient &&
        bill.patientId &&
        (bill.serviceLines?.length ?? 0) > 0
      ) {
        toast.error("Attach the patient again before saving (F4).");
      } else if (current) {
        toast.success("Swapped. The bill you were on is held.");
      }
      if (lines.length === 0) searchRef.current?.focus();
    },
    [heldFromCounter, items, services, refreshHeld, toast],
  );

  const patientBarShown = services.length > 0 || config.clinicOn;

  // F5 or Ctrl+R reloads the page, and the bill being made lives only on this
  // screen. While there is one, the browser asks before it lets go of it.
  useEffect(() => {
    function onUnload(e: BeforeUnloadEvent) {
      const s = useBillStore.getState();
      if (s.lines.length === 0 && s.serviceLines.length === 0) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // Counter shortcuts. Function keys work wherever the cursor is. Letter keys
  // work when the cursor is not in a box that takes words, so P can be
  // pressed from the quantity box but never steals the P of "Paracetamol".
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const fn = /^F\d{1,2}$/.test(e.key);
      // A held-down function key repeats; one press is one action.
      if (fn && e.repeat) {
        e.preventDefault();
        return;
      }
      const target = e.target as HTMLElement | null;
      const words = takesWords(target);
      if (e.key === "F2") {
        e.preventDefault();
        void startNewBill();
      } else if (e.key === "F4" && patientBarShown) {
        e.preventDefault();
        setPatientOpenSignal((n) => n + 1);
      } else if (e.key === "F7") {
        e.preventDefault();
        void doHold();
      } else if (e.key === "F8") {
        e.preventDefault();
        setShowHeld((v) => !v);
      } else if (e.key === "F9") {
        e.preventDefault();
        void doSave();
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if ((e.key === "p" || e.key === "P") && !words && patientBarShown) {
        e.preventDefault();
        setPatientOpenSignal((n) => n + 1);
      } else if (e.key === "?" && (!words || isEmptyBox(target))) {
        // Nothing is ever searched for by a question mark, so it opens the
        // help even from the empty search box, where the cursor usually is.
        e.preventDefault();
        setShowShortcuts(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startNewBill, doHold, doSave, patientBarShown]);

  const batchLine = batchLineId
    ? store.lines.find((l) => l.lineId === batchLineId)
    : null;
  // The active line drives the inline unit panel (last line if none focused).
  const activeLine =
    store.lines.find((l) => l.lineId === store.activeLineId) ??
    store.lines[store.lines.length - 1] ??
    null;

  return (
    <div className="flex h-screen flex-col bg-cream-100">
      {/* top bar */}
      <div className="flex items-center justify-between gap-4 border-b border-line bg-cream-50 px-4 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 rounded-[8px] border border-line bg-cream-50 px-2.5 py-1.5 text-[13px] font-medium text-sage-700 hover:bg-cream-200"
            title="Back to the app"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to app
          </Link>
          <Wordmark name={config.appName} className="text-[15px]" />
          <span className="hidden text-[14px] font-semibold text-sage-900 sm:inline">
            · New bill
          </span>
        </div>
        <div className="flex items-center gap-3">
          <StatusChip />
          <StuckQueue isAdmin={config.isAdmin} />
          <button
            onClick={toggleLang}
            className="rounded-[8px] border border-line px-2 py-1 text-[12px] font-medium text-sage-700 hover:bg-cream-200"
            title="Switch labels"
          >
            {lang === "en" ? "नेप" : "EN"}
          </button>
          <button
            onClick={() => setShowHeld(true)}
            className="flex items-center gap-1.5 rounded-[8px] px-2 py-1.5 text-[13px] text-sage-700 hover:bg-cream-200"
          >
            <PauseCircle className="h-4 w-4" />
            Held {held.length > 0 && `(${held.length})`}
          </button>
          <button
            onClick={() => setShowShortcuts(true)}
            aria-label="Keyboard shortcuts"
            className="rounded-[8px] p-1.5 text-sage-500 hover:bg-cream-200"
          >
            <HelpCircle className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* three zones */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4">
          {store.prebooking && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-sage-300 bg-sage-75 px-4 py-2.5 text-[14px] text-sage-900">
              <span>
                <span className="font-semibold">Pre-booking</span> · {store.prebooking.name}
                {store.prebooking.advancePaisa > 0 && (
                  <>
                    {" "}· Advance <span className="font-semibold tnum">{formatPaisa(store.prebooking.advancePaisa)}</span>
                    {store.prebooking.receiptLabels && <span className="text-sage-600"> ({store.prebooking.receiptLabels})</span>}
                  </>
                )}
              </span>
              <button
                type="button"
                className="text-[13px] text-sage-600 underline-offset-2 hover:text-sage-900 hover:underline"
                onClick={() => {
                  store.setPrebooking(null);
                  window.history.replaceState(null, "", "/billing");
                }}
              >
                Not this booking
              </button>
            </div>
          )}
          <SearchBox
            ref={searchRef}
            items={items}
            services={services}
            racks={racks}
            floor={floor}
            rackDisplay={config.rackDisplay}
            todayIso={config.todayIso}
            onPick={addItem}
            onPickService={(svc) => void addService(svc)}
            onEmptyEnter={() => paymentRef.current?.focusTendered()}
            loading={!catalogFetched && items.length === 0 && services.length === 0}
          />
          {(services.length > 0 || config.clinicOn) && (
            <div className="mt-4">
              <PatientBar
                patient={store.patient}
                required={
                  store.serviceLines.length > 0 ||
                  (store.paymentMethod === "credit" && config.clinicOn)
                }
                requiredFor={
                  store.serviceLines.length > 0 ? "service" : "dues"
                }
                onAttach={(p) => store.setPatient(p)}
                onClear={() => {
                  store.setPatient(null);
                  store.setVisitId(null);
                }}
                openSignal={patientOpenSignal}
              />
            </div>
          )}
          {/* every bill names who referred the patient; nobody is Self (0037) */}
          {doctors.length > 0 && (
            <div className="mt-3">
              <ReferredBy doctors={doctors} />
            </div>
          )}
          <div className="mt-4 flex min-h-[160px] flex-col rounded-[10px] border border-line bg-cream-50 p-4">
            <ServiceLines
              doctors={doctors}
              partners={partners}
              services={services}
              canEditRate={config.canEditRate}
            />
            <BillTable
              config={config}
              onOpenBatch={(id) => setBatchLineId(id)}
              onLeaveLine={() => searchRef.current?.focus()}
            />
          </div>
          <UnitPanel
            line={activeLine}
            todayIso={config.todayIso}
            onSetQtyBase={(baseQty) => {
              if (!activeLine) return;
              store.setUnit(activeLine.lineId, 0);
              store.setQty(activeLine.lineId, baseQty);
              store.setActiveLine(activeLine.lineId);
            }}
          />
        </div>

        <div className="w-full shrink-0 lg:w-[340px]">
          <PaymentPane ref={paymentRef} config={config} saving={saving} lang={lang} onSave={doSave} />
        </div>
      </div>

      {/* dialogs */}
      <BatchPicker
        open={batchLineId !== null}
        onClose={() => setBatchLineId(null)}
        item={batchLine?.item ?? null}
        todayIso={config.todayIso}
        selectedBatchId={batchLine?.overrideBatchId}
        onChoose={(bid) =>
          batchLineId && store.setOverrideBatch(batchLineId, bid)
        }
      />
      <ShortcutSheet open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <HeldTray
        open={showHeld}
        onClose={() => setShowHeld(false)}
        held={held}
        onResume={doResume}
      />

      {/* save stamp — the one moment that animates (Design §3) */}
      {stamp && (
        <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center">
          <div className="rounded-[999px] border-2 border-magenta-600 bg-magenta-100/90 px-6 py-3 text-[20px] font-bold text-magenta-700 motion-safe:animate-[stamp_250ms_ease-out]">
            ✓ {strings.billSaved} · <span className="deva">{npLabels.billSaved}</span>
          </div>
          <style>{`@keyframes stamp{from{opacity:0;transform:scale(1.3)}to{opacity:1;transform:scale(1)}}`}</style>
        </div>
      )}

      {/* print area (hidden on screen) */}
      <div className="print-area">
        {printBill && <InvoiceA4 bill={printBill} />}
      </div>
    </div>
  );
}

function HeldTray({
  open,
  onClose,
  held,
  onResume,
}: {
  open: boolean;
  onClose: () => void;
  held: HeldBill[];
  onResume: (id: string) => void;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);

  // Driven from the keyboard like the rest of the counter: the first held
  // bill takes the cursor, a number key resumes that bill, Esc closes.
  useEffect(() => {
    if (open) firstRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= held.length) {
        e.preventDefault();
        onResume(held[n - 1]!.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, held, onClose, onResume]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end bg-sage-950/30"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="mt-14 mr-4 w-80 rounded-[10px] border border-line bg-cream-50 p-4 shadow-[0_1px_2px_rgb(22_36_27_/_6%),0_4px_12px_rgb(22_36_27_/_5%)]"
      >
        <h2 className="mb-2 text-[15px] font-semibold text-sage-900">
          Held bills
          {held.length > 0 && (
            <span className="ml-2 text-[12px] font-normal text-sage-500">
              press a number to resume · Esc to close
            </span>
          )}
        </h2>
        {held.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-sage-500">
            No held bills.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {held.map((h, i) => (
              <li key={h.id}>
                <button
                  ref={i === 0 ? firstRef : undefined}
                  onClick={() => onResume(h.id)}
                  className="flex w-full items-center justify-between rounded-[8px] border border-line bg-cream-50 px-3 py-2.5 text-left hover:bg-cream-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-700"
                >
                  <span className="flex items-center gap-2 text-[14px] text-sage-900">
                    <kbd className="rounded-[4px] border border-line bg-cream-100 px-1.5 text-[11px] font-semibold text-sage-700">
                      {i + 1}
                    </kbd>
                    {h.patientName || heldSummary(h)}
                  </span>
                  <PlayCircle className="h-4 w-4 text-sage-600" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** A box that takes words, where a letter key must stay a letter. */
function takesWords(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName !== "INPUT") return false;
  const input = el as HTMLInputElement;
  // Quantity, rate, discount and money boxes only ever take numbers.
  return input.inputMode !== "numeric" && input.inputMode !== "decimal";
}

function isEmptyBox(el: HTMLElement | null): boolean {
  return el?.tagName === "INPUT" && (el as HTMLInputElement).value === "";
}

/** "3 items, 1 service" for a held bill with no name on it. */
function heldSummary(h: HeldBill): string {
  const parts: string[] = [];
  if (h.lines.length > 0)
    parts.push(`${h.lines.length} item${h.lines.length === 1 ? "" : "s"}`);
  const svc = h.serviceLines?.length ?? 0;
  if (svc > 0) parts.push(`${svc} service${svc === 1 ? "" : "s"}`);
  return parts.join(", ") || "Empty bill";
}
