import { useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import {
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useLocations } from '@/hooks/useLocations';
import { useEmployees } from '@/hooks/useEmployees';
import { useReservoirs } from '@/hooks/useReservoirs';
import { useAssociationBills } from '@/hooks/useAssociationBills';
import {
  DirectPaymentRecord,
  DirectPaymentSlot,
  useCreateDirectPayment,
  useDeleteDirectPayment,
  useDirectPaymentBalances,
  useDirectPayments,
  useMarkDirectPaymentStatus,
  useUpsertDirectPaymentBalance,
} from '@/hooks/useDirectPayments';

interface LedgerDayRow {
  day: number;
  isoDate: string;
  displayDate: string;
  balance: number;
  transfer1: number;
  transfer2: number;
  transfer3: number;
  purchasing: number;
  kg: number;
  center: number;
  capital: number;
  spending: number;
  remainder: number;
}

function getBillQtyKg(bill: any): number {
  let items = bill.items;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum: number, it: any) => sum + (Number(it.qty) || 0), 0);
}

function formatWhole(value: number, blankIfZero = false): string {
  const rounded = Math.round(value);
  if (blankIfZero && rounded === 0) return '';
  return rounded.toLocaleString('en-US');
}

function formatKg(value: number, blankIfZero = false): string {
  if (blankIfZero && Math.abs(value) < 0.0001) return '';
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatMonthBanner(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

function formatPaidTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export default function DirectPaymentsPage() {
  const { user } = useAuth();
  const { data: locations } = useLocations();
  const { data: employees } = useEmployees();
  const { data: reservoirs } = useReservoirs();
  const { data: associationBills, isLoading: billsLoading } = useAssociationBills();
  const { data: payments, isLoading: paymentsLoading } = useDirectPayments();
  const { data: savedBalances, isLoading: balancesLoading } = useDirectPaymentBalances();

  const createPayment = useCreateDirectPayment();
  const markStatus = useMarkDirectPaymentStatus();
  const deletePayment = useDeleteDirectPayment();
  const upsertBalance = useUpsertDirectPaymentBalance();

  // Filters
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey);
  const [selectedLocationId, setSelectedLocationId] = useState<string>('all');
  const [selectedManagerId, setSelectedManagerId] = useState<string>('all');
  const [includePendingInLedger, setIncludePendingInLedger] = useState<boolean>(false);

  // Opening balance local input state
  const [openingBalanceInput, setOpeningBalanceInput] = useState<string>('0');

  // Add Direct Payout Dialog state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formLocationId, setFormLocationId] = useState('none');
  const [formManagerId, setFormManagerId] = useState('none');
  const [formManagerCustomName, setFormManagerCustomName] = useState('');
  const [formSlot, setFormSlot] = useState<DirectPaymentSlot>('transfer1');
  const [formAmount, setFormAmount] = useState('');
  const [formRefNo, setFormRefNo] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formMarkPaidImmediately, setFormMarkPaidImmediately] = useState(true);

  const locationNameMap = useMemo(() => {
    const map = new Map<string, string>();
    (locations || []).forEach((l) => map.set(l.id, l.name));
    return map;
  }, [locations]);

  const reservoirLocationMap = useMemo(() => {
    const map = new Map<string, string>();
    (reservoirs || []).forEach((r) => {
      if (r.location_id) map.set(r.id, r.location_id);
    });
    return map;
  }, [reservoirs]);

  const employeeMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof employees>[number]>();
    (employees || []).forEach((e) => map.set(e.id, e));
    return map;
  }, [employees]);

  const sortedLocations = useMemo(() => {
    return [...(locations || [])].sort((a, b) => a.name.localeCompare(b.name));
  }, [locations]);

  const managerList = useMemo(() => {
    return (employees || [])
      .filter((e) => e.status !== 'inactive' && e.role !== 'packing_staff')
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [employees]);

  const managerOptions = useMemo(() => {
    return [
      { label: 'Select Manager / Officer...', value: 'none' },
      ...managerList.map((e) => {
        const locNames = (e.assigned_locations || [])
          .map((id) => locationNameMap.get(id))
          .filter(Boolean);
        return {
          label: locNames.length > 0 ? `${e.full_name} (${locNames.join(', ')})` : e.full_name,
          value: e.id,
        };
      }),
    ];
  }, [managerList, locationNameMap]);

  const locationSelectOptions = useMemo(() => {
    return [
      { label: 'General / Unassigned', value: 'none' },
      ...sortedLocations.map((l) => ({ label: l.name, value: l.id })),
    ];
  }, [sortedLocations]);

  // Unique scope key for storing monthly opening balance per (month, center, manager)
  const balanceScopeKey = `${selectedMonth}__${selectedLocationId}__${selectedManagerId}`;

  useEffect(() => {
    const found = (savedBalances || []).find((b) => b.scope_key === balanceScopeKey);
    setOpeningBalanceInput(found ? String(found.opening_balance) : '0');
  }, [savedBalances, balanceScopeKey]);

  const openingBalanceNumber = useMemo(() => {
    const parsed = Number(openingBalanceInput);
    return Number.isFinite(parsed) ? parsed : 0;
  }, [openingBalanceInput]);

  // Filter Direct Payments for the selected Month + Center + Manager
  const scopedPayments = useMemo(() => {
    return (payments || []).filter((p) => {
      if (!p.payment_date?.startsWith(selectedMonth)) return false;
      if (selectedLocationId !== 'all') {
        const emp = p.manager_employee_id ? employeeMap.get(p.manager_employee_id) : null;
        const locMatch =
          p.location_id === selectedLocationId ||
          Boolean(emp?.assigned_locations?.includes(selectedLocationId));
        if (!locMatch) return false;
      }
      if (selectedManagerId !== 'all' && p.manager_employee_id !== selectedManagerId) {
        return false;
      }
      return true;
    });
  }, [payments, selectedMonth, selectedLocationId, selectedManagerId, employeeMap]);

  // Filter Harvest Bills for the selected Month + Center + Manager (Purchasing, KG, Center)
  const billsByDate = useMemo(() => {
    const map = new Map<string, { purchasing: number; kg: number; billCount: number }>();
    const selectedManager = selectedManagerId !== 'all' ? employeeMap.get(selectedManagerId) : null;
    const managerLocSet = new Set<string>(selectedManager?.assigned_locations || []);

    (associationBills || []).forEach((bill: any) => {
      if (bill.status === 'rejected') return;
      const dateStr = (bill.bill_date || '').split('T')[0];
      if (!dateStr || !dateStr.startsWith(selectedMonth)) return;

      const billOfficer = bill.field_officer_employee_id
        ? employeeMap.get(bill.field_officer_employee_id)
        : null;
      const billLocId =
        (bill.reservoir_id ? reservoirLocationMap.get(bill.reservoir_id) : null) ||
        billOfficer?.assigned_locations?.[0] ||
        null;

      if (selectedLocationId !== 'all' && billLocId !== selectedLocationId) {
        return;
      }

      if (selectedManagerId !== 'all') {
        const officerMatch = bill.field_officer_employee_id === selectedManagerId;
        const centerMatch = Boolean(billLocId && managerLocSet.has(billLocId));
        if (!officerMatch && !centerMatch) return;
      }

      const existing = map.get(dateStr) || { purchasing: 0, kg: 0, billCount: 0 };
      existing.purchasing += Number(bill.total) || 0;
      existing.kg += getBillQtyKg(bill);
      existing.billCount += 1;
      map.set(dateStr, existing);
    });

    return map;
  }, [associationBills, selectedMonth, selectedLocationId, selectedManagerId, reservoirLocationMap, employeeMap]);

  // Aggregate Transfers by date & slot
  const transfersByDate = useMemo(() => {
    const map = new Map<string, { transfer1: number; transfer2: number; transfer3: number }>();
    scopedPayments.forEach((p) => {
      if (!includePendingInLedger && p.status !== 'paid') return;
      const dateStr = (p.payment_date || '').split('T')[0];
      if (!dateStr) return;
      const existing = map.get(dateStr) || { transfer1: 0, transfer2: 0, transfer3: 0 };
      const amt = Number(p.amount) || 0;
      if (p.transfer_slot === 'transfer2') existing.transfer2 += amt;
      else if (p.transfer_slot === 'transfer3') existing.transfer3 += amt;
      else existing.transfer1 += amt;
      map.set(dateStr, existing);
    });
    return map;
  }, [scopedPayments, includePendingInLedger]);

  // Build exact day-by-day Monthly Ledger (1st to last day of month)
  const ledgerRows = useMemo<LedgerDayRow[]>(() => {
    const [year, month] = selectedMonth.split('-').map(Number);
    if (!year || !month) return [];
    const daysInMonth = new Date(year, month, 0).getDate();
    const shortYear = String(year).slice(-2);

    const rows: LedgerDayRow[] = [];
    let prevRemainder = openingBalanceNumber;

    for (let day = 1; day <= daysInMonth; day++) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      const isoDate = `${year}-${mm}-${dd}`;
      const displayDate = `${day}-${month}-${shortYear}`;

      const tr = transfersByDate.get(isoDate) || { transfer1: 0, transfer2: 0, transfer3: 0 };
      const bill = billsByDate.get(isoDate) || { purchasing: 0, kg: 0, billCount: 0 };

      const balance = prevRemainder;
      const purchasing = bill.purchasing;
      const kg = bill.kg;
      const center = purchasing;
      const capital = balance + tr.transfer1 + tr.transfer2 + tr.transfer3;
      const spending = center;
      const remainder = capital - spending;

      rows.push({
        day,
        isoDate,
        displayDate,
        balance,
        transfer1: tr.transfer1,
        transfer2: tr.transfer2,
        transfer3: tr.transfer3,
        purchasing,
        kg,
        center,
        capital,
        spending,
        remainder,
      });

      prevRemainder = remainder;
    }

    return rows;
  }, [selectedMonth, openingBalanceNumber, transfersByDate, billsByDate]);

  const ledgerTotals = useMemo(() => {
    const sum = ledgerRows.reduce(
      (acc, r) => {
        acc.transfer1 += r.transfer1;
        acc.transfer2 += r.transfer2;
        acc.transfer3 += r.transfer3;
        acc.purchasing += r.purchasing;
        acc.kg += r.kg;
        acc.center += r.center;
        acc.spending += r.spending;
        return acc;
      },
      { transfer1: 0, transfer2: 0, transfer3: 0, purchasing: 0, kg: 0, center: 0, spending: 0 }
    );
    const totalTransfers = sum.transfer1 + sum.transfer2 + sum.transfer3;
    const closingRemainder = ledgerRows.length > 0 ? ledgerRows[ledgerRows.length - 1].remainder : openingBalanceNumber;
    return { ...sum, totalTransfers, closingRemainder };
  }, [ledgerRows, openingBalanceNumber]);

  const paymentSummary = useMemo(() => {
    const paidRows = scopedPayments.filter((p) => p.status === 'paid');
    const pendingRows = scopedPayments.filter((p) => p.status === 'pending');
    return {
      paidCount: paidRows.length,
      paidAmount: paidRows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
      pendingCount: pendingRows.length,
      pendingAmount: pendingRows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    };
  }, [scopedPayments]);

  const scopeDisplayLabel = useMemo(() => {
    const parts: string[] = [];
    if (selectedLocationId !== 'all') {
      parts.push(locationNameMap.get(selectedLocationId) || 'Selected Center');
    }
    if (selectedManagerId !== 'all') {
      parts.push(employeeMap.get(selectedManagerId)?.full_name || 'Selected Manager');
    }
    return parts.length > 0 ? parts.join(' — ') : 'All Centers & Managers';
  }, [selectedLocationId, selectedManagerId, locationNameMap, employeeMap]);

  const handleSaveOpeningBalance = async () => {
    try {
      await upsertBalance.mutateAsync({
        scope_key: balanceScopeKey,
        month_key: selectedMonth,
        location_id: selectedLocationId !== 'all' ? selectedLocationId : null,
        manager_employee_id: selectedManagerId !== 'all' ? selectedManagerId : null,
        opening_balance: openingBalanceNumber,
        updated_by: user?.id || null,
      });
      toast.success('Opening balance saved for this month.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save opening balance');
    }
  };

  const openAddDialog = () => {
    const today = new Date().toISOString().split('T')[0];
    setFormDate(today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`);
    setFormLocationId(selectedLocationId !== 'all' ? selectedLocationId : 'none');
    setFormManagerId(selectedManagerId !== 'all' ? selectedManagerId : 'none');
    const mgr = selectedManagerId !== 'all' ? employeeMap.get(selectedManagerId) : null;
    setFormManagerCustomName(mgr?.full_name || '');
    setFormSlot('transfer1');
    setFormAmount('');
    setFormRefNo('');
    setFormNotes('');
    setFormMarkPaidImmediately(true);
    setIsAddOpen(true);
  };

  const handleManagerPick = (empId: string) => {
    setFormManagerId(empId);
    if (empId !== 'none') {
      const emp = employeeMap.get(empId);
      if (emp) {
        setFormManagerCustomName(emp.full_name);
        if (emp.assigned_locations?.length && formLocationId === 'none') {
          setFormLocationId(emp.assigned_locations[0]);
        }
      }
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(formAmount);
    if (!formDate) {
      toast.error('Payment date is required.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Please enter a valid payout amount greater than 0.');
      return;
    }

    const pickedEmp = formManagerId !== 'none' ? employeeMap.get(formManagerId) : null;
    const managerName = (formManagerCustomName || pickedEmp?.full_name || '').trim();
    if (!managerName) {
      toast.error('Please select a Center Manager or enter their name.');
      return;
    }

    try {
      await createPayment.mutateAsync({
        payment_date: formDate,
        location_id: formLocationId !== 'none' ? formLocationId : null,
        manager_employee_id: formManagerId !== 'none' ? formManagerId : null,
        manager_name: managerName,
        transfer_slot: formSlot,
        amount: amt,
        reference_no: formRefNo.trim() || null,
        notes: formNotes.trim() || null,
        status: formMarkPaidImmediately ? 'paid' : 'pending',
        paid_by: formMarkPaidImmediately ? (user?.id || null) : null,
        created_by: user?.id || null,
      });

      toast.success(
        formMarkPaidImmediately
          ? `Direct payment (Rs. ${amt.toLocaleString()}) recorded & marked Payment Successful!`
          : `Pending payout (Rs. ${amt.toLocaleString()}) added. Click "Mark Payment Successful" once transferred.`
      );
      setIsAddOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to record direct payment');
    }
  };

  const handleTogglePaid = async (payment: DirectPaymentRecord) => {
    const nextStatus = payment.status === 'paid' ? 'pending' : 'paid';
    try {
      await markStatus.mutateAsync({
        id: payment.id,
        status: nextStatus,
        userId: user?.id || null,
      });
      toast.success(
        nextStatus === 'paid'
          ? `Marked Payment Successful for ${payment.manager_name} (Rs. ${Number(payment.amount).toLocaleString()})!`
          : 'Reverted payment back to Pending.'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update payment status');
    }
  };

  const handleDeletePayment = async (payment: DirectPaymentRecord) => {
    if (!confirm(`Delete this direct payment record for ${payment.manager_name}?`)) return;
    try {
      await deletePayment.mutateAsync(payment.id);
      toast.success('Direct payment record deleted.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete record');
    }
  };

  const handleDownloadPDF = () => {
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const monthTitle = formatMonthBanner(selectedMonth);
      const bannerTitle =
        selectedLocationId !== 'all' || selectedManagerId !== 'all'
          ? `${monthTitle}  —  ${scopeDisplayLabel}`
          : monthTitle;

      // Exact Excel Color Palette (matching user's reference sheet)
      const COLOR_LIGHT_BLUE: [number, number, number] = [155, 194, 230]; // Transfer group header
      const COLOR_SUB_BLUE: [number, number, number] = [217, 225, 242]; // Transfer 1 / 2 subheader
      const COLOR_PINK: [number, number, number] = [234, 153, 153]; // Reservoir Payments header
      const COLOR_SUB_PINK: [number, number, number] = [244, 204, 204]; // Purchasing / KG / Center subheader
      const COLOR_PEACH: [number, number, number] = [248, 203, 173]; // Right top group header
      const COLOR_CAPITAL_BLUE: [number, number, number] = [189, 215, 238]; // Capital subheader
      const COLOR_GREEN_MONTH: [number, number, number] = [169, 208, 142]; // Month banner row
      const COLOR_GREY_TOTAL: [number, number, number] = [191, 191, 191]; // Bottom Total row

      // Page 1: Exact Monthly Excel-Format Ledger Table
      autoTable(doc, {
        startY: 8,
        margin: { left: 8, right: 8, top: 8, bottom: 8 },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.5,
          cellPadding: { top: 1.15, right: 2, bottom: 1.15, left: 2 },
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
          textColor: [0, 0, 0],
          valign: 'middle',
        },
        head: [
          [
            { content: '', styles: { fillColor: [255, 255, 255] } },
            { content: '', styles: { fillColor: [255, 255, 255] } },
            {
              content: 'Direct Transfers',
              colSpan: 3,
              styles: { fillColor: COLOR_LIGHT_BLUE, halign: 'center', fontStyle: 'bold' },
            },
            {
              content: 'Reservoir Payments',
              colSpan: 3,
              styles: { fillColor: COLOR_PINK, halign: 'center', fontStyle: 'bold' },
            },
            {
              content: '',
              colSpan: 3,
              styles: { fillColor: COLOR_PEACH, halign: 'center', fontStyle: 'bold' },
            },
          ],
          [
            { content: '', styles: { fillColor: [255, 255, 255], fontStyle: 'bold' } },
            { content: 'Balance', styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'left' } },
            { content: 'Transfer 1', styles: { fillColor: COLOR_SUB_BLUE, fontStyle: 'bold', halign: 'left' } },
            { content: 'Transfer 2', styles: { fillColor: COLOR_SUB_BLUE, fontStyle: 'bold', halign: 'left' } },
            {
              content: ledgerTotals.transfer3 > 0 ? 'Transfer 3' : '',
              styles: { fillColor: COLOR_SUB_BLUE, fontStyle: 'bold', halign: 'left' },
            },
            { content: 'Purchasing', styles: { fillColor: COLOR_SUB_PINK, fontStyle: 'bold', halign: 'left' } },
            { content: 'KG', styles: { fillColor: COLOR_SUB_PINK, fontStyle: 'bold', halign: 'left' } },
            { content: 'Center', styles: { fillColor: COLOR_SUB_PINK, fontStyle: 'bold', halign: 'left' } },
            { content: 'Capital', styles: { fillColor: COLOR_CAPITAL_BLUE, fontStyle: 'bold', halign: 'left' } },
            { content: 'Spending', styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' } },
            { content: 'Remainder', styles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'left' } },
          ],
          [
            {
              content: bannerTitle,
              colSpan: 11,
              styles: {
                fillColor: COLOR_GREEN_MONTH,
                halign: 'center',
                fontStyle: 'bold',
                fontSize: 8.5,
                cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
              },
            },
          ],
        ],
        body: [
          ...ledgerRows.map((row) => [
            row.displayDate,
            formatWhole(row.balance, false),
            formatWhole(row.transfer1, true),
            formatWhole(row.transfer2, true),
            formatWhole(row.transfer3, true),
            formatWhole(row.purchasing, true),
            formatKg(row.kg, true),
            formatWhole(row.center, true),
            formatWhole(row.capital, false),
            formatWhole(row.spending, false),
            formatWhole(row.remainder, false),
          ]),
          // Bottom Grey Total Row matching Excel sheet
          [
            { content: '', styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold' } },
            { content: 'Total', styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'left' } },
            {
              content: ledgerTotals.transfer1 > 0 ? formatWhole(ledgerTotals.transfer1) : '',
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: ledgerTotals.transfer2 > 0 ? formatWhole(ledgerTotals.transfer2) : '',
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: formatWhole(ledgerTotals.totalTransfers, false),
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: formatWhole(ledgerTotals.purchasing, false),
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: ledgerTotals.kg > 0 ? formatKg(ledgerTotals.kg) : '',
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: formatWhole(ledgerTotals.center, false),
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            { content: '', styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold' } },
            {
              content: formatWhole(ledgerTotals.spending, false),
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
            {
              content: formatWhole(ledgerTotals.closingRemainder, false),
              styles: { fillColor: COLOR_GREY_TOTAL, fontStyle: 'bold', halign: 'right' },
            },
          ],
        ],
        columnStyles: {
          0: { halign: 'right', cellWidth: 22 },
          1: { halign: 'right', cellWidth: 26 },
          2: { halign: 'right', cellWidth: 25 },
          3: { halign: 'right', cellWidth: 25 },
          4: { halign: 'right', cellWidth: 24 },
          5: { halign: 'right', cellWidth: 27 },
          6: { halign: 'right', cellWidth: 21 },
          7: { halign: 'right', cellWidth: 27 },
          8: { halign: 'right', cellWidth: 28 },
          9: { halign: 'right', cellWidth: 26 },
          10: { halign: 'right', cellWidth: 30 },
        },
      });

      // Page 2: Direct Payment Confirmation Logs
      doc.addPage('a4', 'landscape');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text(`Direct Payment Confirmation Logs — ${bannerTitle}`, 10, 14);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(90, 90, 90);
      doc.text(
        `Generated: ${new Date().toLocaleString('en-US')}   |   Successful Payouts: ${paymentSummary.paidCount} (Rs. ${paymentSummary.paidAmount.toLocaleString()})   |   Pending: ${paymentSummary.pendingCount} (Rs. ${paymentSummary.pendingAmount.toLocaleString()})`,
        10,
        20
      );
      doc.setTextColor(0, 0, 0);

      const logRows = scopedPayments.map((p, idx) => [
        String(idx + 1),
        p.payment_date,
        p.locations?.name || (p.location_id ? locationNameMap.get(p.location_id) || '—' : 'General'),
        p.manager_name || p.employees?.full_name || '—',
        p.transfer_slot === 'transfer1' ? 'Transfer 1' : p.transfer_slot === 'transfer2' ? 'Transfer 2' : 'Transfer 3',
        `Rs. ${Number(p.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        p.reference_no || '—',
        p.status === 'paid' ? 'Payment Successful' : 'Pending',
        formatPaidTimestamp(p.paid_at),
        p.notes || '—',
      ]);

      autoTable(doc, {
        startY: 25,
        margin: { left: 10, right: 10 },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 8.5,
          cellPadding: 2.2,
          lineColor: [180, 180, 180],
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: [30, 64, 175],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
        },
        head: [[
          '#',
          'Date',
          'Center',
          'Center Manager',
          'Slot',
          'Amount (LKR)',
          'Ref / Voucher',
          'Status',
          'Marked Paid At',
          'Notes',
        ]],
        body:
          logRows.length > 0
            ? logRows
            : [['', 'No direct payments recorded for this filter/month.', '', '', '', '', '', '', '', '']],
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 7) {
            if (data.cell.raw === 'Payment Successful') {
              data.cell.styles.textColor = [22, 163, 74];
              data.cell.styles.fontStyle = 'bold';
            } else if (data.cell.raw === 'Pending') {
              data.cell.styles.textColor = [217, 119, 6];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        },
      });

      const safeScope = scopeDisplayLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      doc.save(`Direct_Payments_${selectedMonth}_${safeScope || 'All'}.pdf`);
      toast.success('Direct Payments PDF downloaded!');
    } catch (err: any) {
      console.error('PDF export error:', err);
      toast.error('Failed to generate PDF report');
    }
  };

  if (paymentsLoading || billsLoading || balancesLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="animate-fade-in max-w-[1600px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/40 pb-5">
        <div>
          <h1 className="text-3xl font-display font-bold bg-gradient-to-r from-primary to-emerald-600 bg-clip-text text-transparent tracking-tight flex items-center gap-2.5">
            <Banknote className="h-7 w-7 text-primary shrink-0" />
            Direct Payments
          </h1>
          <p className="text-muted-foreground mt-1">
            Record direct payouts to Center Managers, mark payments as successful, and download the monthly Excel-format ledger PDF.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" onClick={handleDownloadPDF} className="font-semibold border-primary/30">
            <Download className="h-4 w-4 mr-2 text-rose-600" />
            Download PDF (Excel Table)
          </Button>
          <Button onClick={openAddDialog} className="gradient-water text-white font-bold shadow-md">
            <Plus className="h-4 w-4 mr-2" />
            Record Direct Payout
          </Button>
        </div>
      </div>

      {/* Filters & Opening Balance Bar */}
      <Card className="border-border/60 shadow-sm">
        <CardContent className="pt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                Month
              </Label>
              <Input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value || getCurrentMonthKey())}
                className="font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                Center / Location
              </Label>
              <Select value={selectedLocationId} onValueChange={setSelectedLocationId}>
                <SelectTrigger className="font-semibold">
                  <SelectValue placeholder="All Centers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Centers</SelectItem>
                  {sortedLocations.map((loc) => (
                    <SelectItem key={loc.id} value={loc.id}>
                      {loc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-primary" />
                Center Manager
              </Label>
              <Select value={selectedManagerId} onValueChange={setSelectedManagerId}>
                <SelectTrigger className="font-semibold">
                  <SelectValue placeholder="All Managers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Managers</SelectItem>
                  {managerList.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-primary" />
                Opening Balance (Day 1)
              </Label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  step="1"
                  value={openingBalanceInput}
                  onChange={(e) => setOpeningBalanceInput(e.target.value)}
                  placeholder="e.g. -229870"
                  className="font-mono font-bold"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveOpeningBalance}
                  disabled={upsertBalance.isPending}
                  title="Save Opening Balance for this month & filter"
                >
                  {upsertBalance.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 text-primary" />
                  )}
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/40 text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <span>Viewing:</span>
              <Badge variant="outline" className="font-semibold text-foreground">
                {formatMonthBanner(selectedMonth)} • {scopeDisplayLabel}
              </Badge>
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <Switch
                checked={includePendingInLedger}
                onCheckedChange={setIncludePendingInLedger}
              />
              <span className="font-medium text-muted-foreground">
                Include Pending payouts in Transfer columns (default: Payment Successful only)
              </span>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="border-sky-500/20 bg-gradient-to-br from-sky-500/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Transfers</p>
              <p className="text-xl font-black text-sky-700 dark:text-sky-400 mt-1">
                Rs. {ledgerTotals.totalTransfers.toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground">{paymentSummary.paidCount} successful</p>
            </div>
            <Banknote className="h-6 w-6 text-sky-600 opacity-80" />
          </CardContent>
        </Card>

        <Card className="border-rose-500/20 bg-gradient-to-br from-rose-500/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Reservoir Payments</p>
              <p className="text-xl font-black text-rose-700 dark:text-rose-400 mt-1">
                Rs. {Math.round(ledgerTotals.purchasing).toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground">Auto-summed from bills</p>
            </div>
            <FileText className="h-6 w-6 text-rose-600 opacity-80" />
          </CardContent>
        </Card>

        <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total KG</p>
              <p className="text-xl font-black text-emerald-700 dark:text-emerald-400 mt-1">
                {ledgerTotals.kg.toFixed(2)} <span className="text-xs font-bold">kg</span>
              </p>
              <p className="text-[11px] text-muted-foreground">Monthly harvest qty</p>
            </div>
            <Scale className="h-6 w-6 text-emerald-600 opacity-80" />
          </CardContent>
        </Card>

        <Card className="border-amber-500/20 bg-gradient-to-br from-amber-500/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pending Payouts</p>
              <p className="text-xl font-black text-amber-600 mt-1">{paymentSummary.pendingCount}</p>
              <p className="text-[11px] text-muted-foreground">
                Rs. {paymentSummary.pendingAmount.toLocaleString()}
              </p>
            </div>
            <Clock className="h-6 w-6 text-amber-600 opacity-80" />
          </CardContent>
        </Card>

        <Card className="border-primary/20 bg-gradient-to-br from-primary/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Closing Remainder</p>
              <p
                className={`text-xl font-black mt-1 ${
                  ledgerTotals.closingRemainder >= 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                Rs. {Math.round(ledgerTotals.closingRemainder).toLocaleString()}
              </p>
              <p className="text-[11px] text-muted-foreground">End of {formatMonthBanner(selectedMonth)}</p>
            </div>
            <Wallet className="h-6 w-6 text-primary opacity-80" />
          </CardContent>
        </Card>
      </div>

      {/* Direct Payouts & Payment Successful Logs Card */}
      <Card className="shadow-sm">
        <CardHeader className="border-b bg-muted/20 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Direct Payouts &amp; Payment Confirmation Logs ({scopedPayments.length})
              </CardTitle>
              <CardDescription>
                Click <strong>Mark Payment Successful</strong> on any payout to confirm the transfer, log the timestamp, and reflect it in the monthly sheet &amp; PDF.
              </CardDescription>
            </div>
            <Button size="sm" onClick={openAddDialog} className="gradient-water text-white font-semibold shrink-0">
              <Plus className="h-4 w-4 mr-1.5" />
              Add Payout
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Center</TableHead>
                <TableHead>Center Manager</TableHead>
                <TableHead>Slot</TableHead>
                <TableHead className="text-right">Amount (LKR)</TableHead>
                <TableHead>Ref / Notes</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Confirmed At</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scopedPayments.map((p) => {
                const centerName =
                  p.locations?.name || (p.location_id ? locationNameMap.get(p.location_id) : null) || 'General';
                const slotLabel =
                  p.transfer_slot === 'transfer2'
                    ? 'Transfer 2'
                    : p.transfer_slot === 'transfer3'
                      ? 'Transfer 3'
                      : 'Transfer 1';
                return (
                  <TableRow key={p.id} className="hover:bg-muted/40">
                    <TableCell className="whitespace-nowrap font-mono font-medium">{p.payment_date}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="outline" className="gap-1">
                        <MapPin className="h-3 w-3 text-primary" />
                        {centerName}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold">{p.manager_name || p.employees?.full_name || '—'}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="text-xs font-medium">
                        {slotLabel}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-primary whitespace-nowrap">
                      Rs. {Number(p.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-[200px]">
                      {p.reference_no && <div className="font-mono font-semibold text-foreground">#{p.reference_no}</div>}
                      {p.notes && <div className="truncate">{p.notes}</div>}
                      {!p.reference_no && !p.notes && '—'}
                    </TableCell>
                    <TableCell>
                      {p.status === 'paid' ? (
                        <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white gap-1 whitespace-nowrap">
                          <CheckCircle2 className="h-3 w-3" />
                          Payment Successful
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-amber-500/10 text-amber-700 border-amber-500/30 gap-1 whitespace-nowrap">
                          <Clock className="h-3 w-3" />
                          Pending
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatPaidTimestamp(p.paid_at)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {p.status === 'pending' ? (
                          <Button
                            size="sm"
                            onClick={() => handleTogglePaid(p)}
                            disabled={markStatus.isPending}
                            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Payment Successful
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleTogglePaid(p)}
                            disabled={markStatus.isPending}
                            className="h-8 text-xs gap-1"
                            title="Revert to Pending"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Undo
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDeletePayment(p)}
                          className="h-8 w-8 text-destructive hover:bg-destructive/10"
                          title="Delete record"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {scopedPayments.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                    No direct payouts recorded for {formatMonthBanner(selectedMonth)}. Click &ldquo;Record Direct Payout&rdquo; to add one.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Monthly Excel-Format Ledger Preview Table */}
      <Card className="overflow-hidden shadow-md border-border">
        <CardHeader className="bg-muted/20 border-b pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">Monthly Direct Payments Ledger Sheet (PDF Preview)</CardTitle>
              <CardDescription>
                Exact format exported to PDF — combines confirmed Direct Transfers with daily Reservoir Payments (Purchasing, KG, Center).
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={handleDownloadPDF} className="font-semibold">
              <Download className="h-4 w-4 mr-1.5 text-rose-600" />
              Download PDF
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full border-collapse text-xs font-sans bg-white text-black min-w-[950px]">
            <thead>
              {/* Top Grouped Header Row */}
              <tr>
                <th className="border border-black/60 bg-white px-2 py-1.5 w-[84px]"></th>
                <th className="border border-black/60 bg-white px-2 py-1.5 w-[100px]"></th>
                <th
                  colSpan={3}
                  className="border border-black/60 px-2 py-1.5 text-center font-bold"
                  style={{ backgroundColor: '#9bc2e6' }}
                >
                  Direct Transfers
                </th>
                <th
                  colSpan={3}
                  className="border border-black/60 px-2 py-1.5 text-center font-bold"
                  style={{ backgroundColor: '#ea9999' }}
                >
                  Reservoir Payments
                </th>
                <th
                  colSpan={3}
                  className="border border-black/60 px-2 py-1.5 text-center font-bold"
                  style={{ backgroundColor: '#f8cbad' }}
                ></th>
              </tr>
              {/* Second Sub-Header Row */}
              <tr>
                <th className="border border-black/60 bg-white px-2 py-1.5 text-left font-bold"></th>
                <th className="border border-black/60 bg-white px-2 py-1.5 text-left font-bold">Balance</th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#d9e1f2' }}
                >
                  Transfer 1
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#d9e1f2' }}
                >
                  Transfer 2
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#d9e1f2' }}
                >
                  {ledgerTotals.transfer3 > 0 ? 'Transfer 3' : ''}
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#f4cccc' }}
                >
                  Purchasing
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#f4cccc' }}
                >
                  KG
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#f4cccc' }}
                >
                  Center
                </th>
                <th
                  className="border border-black/60 px-2 py-1.5 text-left font-bold"
                  style={{ backgroundColor: '#bdd7ee' }}
                >
                  Capital
                </th>
                <th className="border border-black/60 bg-white px-2 py-1.5 text-center font-bold">Spending</th>
                <th className="border border-black/60 bg-white px-2 py-1.5 text-left font-bold">Remainder</th>
              </tr>
              {/* Green Full-Width Month Banner */}
              <tr>
                <th
                  colSpan={11}
                  className="border border-black/60 px-3 py-1.5 text-center font-bold text-sm"
                  style={{ backgroundColor: '#a9d08e' }}
                >
                  {formatMonthBanner(selectedMonth)}
                  {selectedLocationId !== 'all' || selectedManagerId !== 'all' ? ` — ${scopeDisplayLabel}` : ''}
                </th>
              </tr>
            </thead>
            <tbody>
              {ledgerRows.map((row) => (
                <tr key={row.isoDate} className="hover:bg-blue-50/40">
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{row.displayDate}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatWhole(row.balance)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono font-semibold text-blue-900">
                    {formatWhole(row.transfer1, true)}
                  </td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono font-semibold text-blue-900">
                    {formatWhole(row.transfer2, true)}
                  </td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono font-semibold text-blue-900">
                    {formatWhole(row.transfer3, true)}
                  </td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatWhole(row.purchasing, true)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatKg(row.kg, true)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatWhole(row.center, true)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatWhole(row.capital)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono">{formatWhole(row.spending)}</td>
                  <td className="border border-black/40 px-2 py-1 text-right font-mono font-semibold">
                    {formatWhole(row.remainder)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#bfbfbf' }} className="font-bold">
                <td className="border border-black/60 px-2 py-1.5"></td>
                <td className="border border-black/60 px-2 py-1.5 text-left">Total</td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {ledgerTotals.transfer1 > 0 ? formatWhole(ledgerTotals.transfer1) : ''}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {ledgerTotals.transfer2 > 0 ? formatWhole(ledgerTotals.transfer2) : ''}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {formatWhole(ledgerTotals.totalTransfers)}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {formatWhole(ledgerTotals.purchasing)}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {ledgerTotals.kg > 0 ? formatKg(ledgerTotals.kg) : ''}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {formatWhole(ledgerTotals.center)}
                </td>
                <td className="border border-black/60 px-2 py-1.5"></td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {formatWhole(ledgerTotals.spending)}
                </td>
                <td className="border border-black/60 px-2 py-1.5 text-right font-mono">
                  {formatWhole(ledgerTotals.closingRemainder)}
                </td>
              </tr>
            </tfoot>
          </table>
        </CardContent>
      </Card>

      {/* Record Direct Payout Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="h-5 w-5 text-primary" />
              Record Direct Payout to Center Manager
            </DialogTitle>
            <DialogDescription>
              Log a direct payout/transfer to a Center Manager. Confirmed payouts automatically populate Transfer 1/2/3 in the monthly ledger and PDF report.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="dp_date">Payment Date *</Label>
                <Input
                  id="dp_date"
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Transfer Column *</Label>
                <Select value={formSlot} onValueChange={(v) => setFormSlot(v as DirectPaymentSlot)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="transfer1">Transfer 1</SelectItem>
                    <SelectItem value="transfer2">Transfer 2</SelectItem>
                    <SelectItem value="transfer3">Transfer 3</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Center Manager (Staff)</Label>
                <SearchableSelect
                  options={managerOptions}
                  value={formManagerId}
                  onValueChange={handleManagerPick}
                  placeholder="Select manager..."
                />
              </div>
              <div className="space-y-2">
                <Label>Center / Location</Label>
                <SearchableSelect
                  options={locationSelectOptions}
                  value={formLocationId}
                  onValueChange={(v) => setFormLocationId(v || 'none')}
                  placeholder="Select center..."
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="dp_manager_name">Recipient / Manager Name *</Label>
              <Input
                id="dp_manager_name"
                value={formManagerCustomName}
                onChange={(e) => setFormManagerCustomName(e.target.value)}
                placeholder="e.g. Amal Fernando"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="dp_amount">Amount (LKR) *</Label>
                <Input
                  id="dp_amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  placeholder="e.g. 70000"
                  className="font-mono font-bold text-base"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dp_ref">Bank Ref / Slip No (Optional)</Label>
                <Input
                  id="dp_ref"
                  value={formRefNo}
                  onChange={(e) => setFormRefNo(e.target.value)}
                  placeholder="e.g. TXN-88412"
                  className="font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="dp_notes">Notes (Optional)</Label>
              <Textarea
                id="dp_notes"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                rows={2}
                placeholder="Bank transfer / cash payout details..."
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl border bg-emerald-500/5 border-emerald-500/20">
              <div className="space-y-0.5 pr-3">
                <Label className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  Mark as Payment Successful immediately
                </Label>
                <p className="text-xs text-muted-foreground">
                  Leave OFF to save as Pending and click &ldquo;Mark Payment Successful&rdquo; later.
                </p>
              </div>
              <Switch
                checked={formMarkPaidImmediately}
                onCheckedChange={setFormMarkPaidImmediately}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createPayment.isPending} className="gradient-water text-white font-bold">
                {createPayment.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {formMarkPaidImmediately ? 'Save & Mark Paid' : 'Save as Pending'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
