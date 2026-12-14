import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import {
  Plus,
  Download,
  FileSpreadsheet,
  Save,
  Loader2,
  Camera,
  Trash2,
  Inbox,
  MapPin,
  Share2,
  Image as ImageIcon,
  FileText,
  Filter,
  Edit,
  Eye,
  Receipt,
  Sparkles,
  Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { CameraCapture } from '@/components/ui/camera-capture';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { exportToCSV, exportToPDF, captureAsImage } from '@/lib/exportUtils';
import { compressAndUploadBillImage, isValidImageUrl } from '@/lib/imageUpload';
import { useAuth } from '@/context/AuthContext';
import { useLocations } from '@/hooks/useLocations';
import { useReservoirs } from '@/hooks/useReservoirs';
import { useEmployees } from '@/hooks/useEmployees';
import { useAssociationBills } from '@/hooks/useAssociationBills';
import { useExpenseBills, ExpenseBillRecord } from '@/hooks/useExpenseBills';
import { useEffectiveEmployeeScope } from '@/hooks/useModuleAccessRestrictions';
import {
  useCenterExpenses,
  useCreateCenterExpense,
  useUpdateCenterExpense,
  useDeleteCenterExpense,
  CenterExpenseRecord,
} from '@/hooks/useCenterExpenses';

interface MergedSheetRow {
  rowKey: string;
  manualRecordId: string | null;
  manualRecord: CenterExpenseRecord | null;
  entry_date: string;
  location_id: string | null;
  location_name: string;
  balance: number;
  transfer1: number;
  transfer2: number;
  transfer3: number;
  // Combined totals (manual + auto-synced from Bill Entry)
  ice_quantity: number;
  ice: number;
  commission: number;
  fuel: number;
  mileage: number;
  food: number;
  other_ops: number;
  purchasing_kg: number;
  purchasing_center: number;
  other_purchasing: number;
  capital: number;
  spending: number;
  remainder: number;
  // Auto-sync metadata
  harvestBillCount: number;
  autoPurchasingKg: number;
  autoPurchasingValue: number;
  harvestBills: any[];
  expenseBills: ExpenseBillRecord[];
  autoExpenseTotal: number;
  receipts: Array<{
    id: string;
    type: string;
    category: string;
    amount: number;
    fileUrl?: string;
    source: 'manual' | 'expense_bill';
    officerName?: string | null;
    billNo?: string | null;
    notes?: string | null;
  }>;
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

export default function CenterExpensesPage() {
  const { user } = useAuth();
  const { data: locations } = useLocations();
  const { data: reservoirs } = useReservoirs();
  const { data: employees } = useEmployees();
  const { data: associationBills, isLoading: billsLoading } = useAssociationBills();
  const { data: expenseBills, isLoading: expBillsLoading } = useExpenseBills();
  const { data: dbRecords, isLoading: expensesLoading } = useCenterExpenses();
  const {
    isCenterExpensesRestricted,
    assignedLocationIds,
    isLoading: scopeLoading,
  } = useEffectiveEmployeeScope();

  const createExpense = useCreateCenterExpense();
  const updateExpense = useUpdateCenterExpense();
  const deleteExpense = useDeleteCenterExpense();

  const [selectedCenterFilter, setSelectedCenterFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [breakdownRow, setBreakdownRow] = useState<MergedSheetRow | null>(null);

  const [formData, setFormData] = useState({
    entry_date: new Date().toISOString().split('T')[0],
    location_id: 'none',
    balance: 0,
    transfer1: 0,
    transfer2: 0,
    transfer3: 0,
    ice_quantity: 0,
    ice: 0,
    commission: 0,
    fuel: 0,
    mileage: 0,
    food: 0,
    other_ops: 0,
    purchasing_kg: 0,
    purchasing_center: 0,
    other_purchasing: 0,
    capital: 0,
  });

  const [receipts, setReceipts] = useState<
    { id: string; type: string; category: string; amount: number; file: File | null; preview: string; fileUrl?: string }[]
  >([]);
  const [cameraOpenFor, setCameraOpenFor] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState<Record<string, boolean>>({});

  const sortedLocations = useMemo(() => {
    const base = isCenterExpensesRestricted
      ? (locations || []).filter((l) => assignedLocationIds.includes(l.id))
      : locations || [];
    return [...base].sort((a, b) => a.name.localeCompare(b.name));
  }, [locations, isCenterExpensesRestricted, assignedLocationIds]);

  // Keep selected center synced with officer's allowed centers when restricted
  useEffect(() => {
    if (!isCenterExpensesRestricted) return;
    if (assignedLocationIds.length === 1) {
      if (selectedCenterFilter !== assignedLocationIds[0]) {
        setSelectedCenterFilter(assignedLocationIds[0]);
      }
    } else if (
      assignedLocationIds.length > 1 &&
      selectedCenterFilter !== 'all' &&
      !assignedLocationIds.includes(selectedCenterFilter)
    ) {
      setSelectedCenterFilter('all');
    } else if (assignedLocationIds.length === 0 && selectedCenterFilter !== 'all') {
      setSelectedCenterFilter('all');
    }
  }, [isCenterExpensesRestricted, assignedLocationIds, selectedCenterFilter]);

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

  const employeeDefaultLocationMap = useMemo(() => {
    const map = new Map<string, string>();
    (employees || []).forEach((e) => {
      if (e.assigned_locations?.length) {
        map.set(e.id, e.assigned_locations[0]);
      }
    });
    return map;
  }, [employees]);

  // 1. Aggregate Harvest Bills by (date, center)
  const harvestByDateCenter = useMemo(() => {
    const map = new Map<string, { totalKg: number; totalValue: number; bills: any[] }>();
    (associationBills || []).forEach((bill: any) => {
      if (bill.status === 'rejected') return;
      const dateStr = (bill.bill_date || '').split('T')[0];
      if (!dateStr) return;

      const locId =
        (bill.reservoir_id ? reservoirLocationMap.get(bill.reservoir_id) : null) ||
        (bill.field_officer_employee_id ? employeeDefaultLocationMap.get(bill.field_officer_employee_id) : null) ||
        null;

      const key = `${dateStr}__${locId || 'unassigned'}`;
      const existing = map.get(key) || { totalKg: 0, totalValue: 0, bills: [] };
      const kg = getBillQtyKg(bill);
      const val = Number(bill.total) || 0;
      existing.totalKg += kg;
      existing.totalValue += val;
      existing.bills.push({ ...bill, computedKg: kg });
      map.set(key, existing);
    });
    return map;
  }, [associationBills, reservoirLocationMap, employeeDefaultLocationMap]);

  // 2. Aggregate Expense Bills (Ice, Commission, Fuel, DAF 1779, Food, Other) by (date, center)
  const expenseBillsByDateCenter = useMemo(() => {
    const map = new Map<
      string,
      {
        iceQty: number;
        ice: number;
        commission: number;
        fuel: number;
        mileage: number;
        food: number;
        otherOps: number;
        total: number;
        bills: ExpenseBillRecord[];
      }
    >();

    (expenseBills || []).forEach((eb) => {
      const dateStr = (eb.entry_date || '').split('T')[0];
      if (!dateStr) return;
      const locId =
        eb.location_id ||
        (eb.field_officer_employee_id ? employeeDefaultLocationMap.get(eb.field_officer_employee_id) : null) ||
        null;

      const key = `${dateStr}__${locId || 'unassigned'}`;
      const existing = map.get(key) || {
        iceQty: 0,
        ice: 0,
        commission: 0,
        fuel: 0,
        mileage: 0,
        food: 0,
        otherOps: 0,
        total: 0,
        bills: [],
      };

      const amt = Number(eb.amount) || 0;
      const cat = (eb.category || '').toLowerCase().trim();

      if (cat === 'ice') {
        existing.ice += amt;
        existing.iceQty += Number(eb.ice_quantity) || 0;
      } else if (cat === 'commission') {
        existing.commission += amt;
      } else if (cat === 'fuel') {
        existing.fuel += amt;
      } else if (
        cat === 'vehicle / transport' ||
        cat === 'vehicle' ||
        cat === 'transport' ||
        cat === 'mileage' ||
        cat === 'daf 1779'
      ) {
        existing.mileage += amt;
      } else if (cat === 'food') {
        existing.food += amt;
      } else {
        existing.otherOps += amt;
      }

      existing.total += amt;
      existing.bills.push(eb);
      map.set(key, existing);
    });

    return map;
  }, [expenseBills, employeeDefaultLocationMap]);

  // 3. Merge manual center_expenses + auto-aggregated harvest bills + auto-aggregated expense bills per (date, center)
  const mergedRows = useMemo<MergedSheetRow[]>(() => {
    const allKeys = new Set<string>();
    const manualByKey = new Map<string, CenterExpenseRecord[]>();

    (dbRecords || []).forEach((rec) => {
      const dateStr = (rec.entry_date || '').split('T')[0];
      const key = `${dateStr}__${rec.location_id || 'unassigned'}`;
      allKeys.add(key);
      const list = manualByKey.get(key) || [];
      list.push(rec);
      manualByKey.set(key, list);
    });

    harvestByDateCenter.forEach((_, key) => allKeys.add(key));
    expenseBillsByDateCenter.forEach((_, key) => allKeys.add(key));

    const rows: MergedSheetRow[] = [];

    allKeys.forEach((key) => {
      const [dateStr, locPart] = key.split('__');
      const locId = locPart === 'unassigned' ? null : locPart;
      const manuals = manualByKey.get(key) || [];
      const primaryManual = manuals[0] || null;
      const harvest = harvestByDateCenter.get(key);
      const exp = expenseBillsByDateCenter.get(key);

      const locName =
        (locId ? locationNameMap.get(locId) : null) ||
        primaryManual?.locations?.name ||
        primaryManual?.location_name ||
        exp?.bills[0]?.location_name ||
        exp?.bills[0]?.locations?.name ||
        'General';

      // Sum manual center_expenses rows for that (date, center) if multiple exist
      const mBalance = manuals.reduce((s, r) => s + (Number(r.balance) || 0), 0);
      const mT1 = manuals.reduce((s, r) => s + (Number(r.transfer1) || 0), 0);
      const mT2 = manuals.reduce((s, r) => s + (Number(r.transfer2) || 0), 0);
      const mT3 = manuals.reduce((s, r) => s + (Number(r.transfer3) || 0), 0);
      const mIceQty = manuals.reduce((s, r) => s + (Number(r.ice_quantity) || 0), 0);
      const mIce = manuals.reduce((s, r) => s + (Number(r.ice) || 0), 0);
      const mCommission = manuals.reduce((s, r) => s + (Number(r.commission) || 0), 0);
      const mFuel = manuals.reduce((s, r) => s + (Number(r.fuel) || 0), 0);
      const mMileage = manuals.reduce((s, r) => s + (Number(r.mileage) || 0), 0);
      const mFood = manuals.reduce((s, r) => s + (Number(r.food) || 0), 0);
      const mOtherOps = manuals.reduce((s, r) => s + (Number(r.other_ops) || 0), 0);
      const mPurchKg = manuals.reduce((s, r) => s + (Number(r.purchasing_kg) || 0), 0);
      const mPurchCenter = manuals.reduce((s, r) => s + (Number(r.purchasing_center) || 0), 0);
      const mOtherPurch = manuals.reduce((s, r) => s + (Number(r.other_purchasing) || 0), 0);
      const mCapital = manuals.reduce((s, r) => s + (Number(r.capital) || 0), 0);

      const ice_quantity = mIceQty + (exp?.iceQty || 0);
      const ice = mIce + (exp?.ice || 0);
      const commission = mCommission + (exp?.commission || 0);
      const fuel = mFuel + (exp?.fuel || 0);
      const mileage = mMileage + (exp?.mileage || 0);
      const food = mFood + (exp?.food || 0);
      const other_ops = mOtherOps + (exp?.otherOps || 0);

      const autoPurchasingKg = harvest?.totalKg || 0;
      const autoPurchasingValue = harvest?.totalValue || 0;
      const purchasing_kg = mPurchKg + autoPurchasingKg;
      const purchasing_center = mPurchCenter + autoPurchasingValue;
      const other_purchasing = mOtherPurch;

      const spending =
        ice + commission + fuel + mileage + food + other_ops + purchasing_center + other_purchasing;
      const remainder = mCapital + mT1 + mT2 + mT3 - spending;

      const manualReceipts = manuals.flatMap((m) =>
        (m.receipts || []).map((rc) => ({
          ...rc,
          source: 'manual' as const,
        }))
      );

      const expenseBillReceipts = (exp?.bills || []).map((eb) => ({
        id: `eb-${eb.id}`,
        type: eb.bill_type || 'Bill',
        category: eb.category,
        amount: Number(eb.amount) || 0,
        fileUrl: eb.photo_url || undefined,
        source: 'expense_bill' as const,
        officerName: eb.field_officer_name || eb.employees?.full_name || null,
        billNo: eb.bill_no || null,
        notes: eb.notes || null,
      }));

      rows.push({
        rowKey: key,
        manualRecordId: primaryManual?.id || null,
        manualRecord: primaryManual,
        entry_date: dateStr,
        location_id: locId,
        location_name: locName,
        balance: mBalance,
        transfer1: mT1,
        transfer2: mT2,
        transfer3: mT3,
        ice_quantity,
        ice,
        commission,
        fuel,
        mileage,
        food,
        other_ops,
        purchasing_kg,
        purchasing_center,
        other_purchasing,
        capital: mCapital,
        spending,
        remainder,
        harvestBillCount: harvest?.bills.length || 0,
        autoPurchasingKg,
        autoPurchasingValue,
        harvestBills: harvest?.bills || [],
        expenseBills: exp?.bills || [],
        autoExpenseTotal: exp?.total || 0,
        receipts: [...expenseBillReceipts, ...manualReceipts],
      });
    });

    const finalRows = isCenterExpensesRestricted
      ? rows.filter((r) => Boolean(r.location_id && assignedLocationIds.includes(r.location_id)))
      : rows;

    return finalRows.sort((a, b) => {
      const dateCmp = b.entry_date.localeCompare(a.entry_date);
      if (dateCmp !== 0) return dateCmp;
      return a.location_name.localeCompare(b.location_name);
    });
  }, [dbRecords, harvestByDateCenter, expenseBillsByDateCenter, locationNameMap, isCenterExpensesRestricted, assignedLocationIds]);

  const filteredRecords = useMemo(() => {
    return mergedRows.filter((rec) => {
      if (selectedCenterFilter !== 'all') {
        if (selectedCenterFilter === 'unassigned') {
          if (rec.location_id) return false;
        } else if (rec.location_id !== selectedCenterFilter) {
          return false;
        }
      }
      if (startDate && rec.entry_date < startDate) return false;
      if (endDate && rec.entry_date > endDate) return false;
      return true;
    });
  }, [mergedRows, selectedCenterFilter, startDate, endDate]);

  const sheetTotals = useMemo(() => {
    return filteredRecords.reduce(
      (acc, r) => {
        acc.balance += r.balance;
        acc.transfer1 += r.transfer1;
        acc.transfer2 += r.transfer2;
        acc.transfer3 += r.transfer3;
        acc.ice_quantity += r.ice_quantity;
        acc.ice += r.ice;
        acc.commission += r.commission;
        acc.fuel += r.fuel;
        acc.mileage += r.mileage;
        acc.food += r.food;
        acc.other_ops += r.other_ops;
        acc.purchasing_kg += r.purchasing_kg;
        acc.purchasing_center += r.purchasing_center;
        acc.other_purchasing += r.other_purchasing;
        acc.capital += r.capital;
        acc.spending += r.spending;
        acc.remainder += r.remainder;
        acc.harvestBillCount += r.harvestBillCount;
        return acc;
      },
      {
        balance: 0,
        transfer1: 0,
        transfer2: 0,
        transfer3: 0,
        ice_quantity: 0,
        ice: 0,
        commission: 0,
        fuel: 0,
        mileage: 0,
        food: 0,
        other_ops: 0,
        purchasing_kg: 0,
        purchasing_center: 0,
        other_purchasing: 0,
        capital: 0,
        spending: 0,
        remainder: 0,
        harvestBillCount: 0,
      }
    );
  }, [filteredRecords]);

  const selectedCenterLabel = useMemo(() => {
    if (selectedCenterFilter === 'all') return 'All Centers';
    if (selectedCenterFilter === 'unassigned') return 'General / Unassigned';
    return locationNameMap.get(selectedCenterFilter) || 'Selected Center';
  }, [selectedCenterFilter, locationNameMap]);

  const centerCounts = useMemo(() => {
    const counts: Record<string, number> = { all: mergedRows.length };
    mergedRows.forEach((r) => {
      const key = r.location_id || 'unassigned';
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [mergedRows]);

  // Live auto-synced preview for the currently selected (date, center) inside the Add/Edit Dialog
  const dialogAutoPreview = useMemo(() => {
    const locKey = formData.location_id && formData.location_id !== 'none' ? formData.location_id : 'unassigned';
    const key = `${formData.entry_date}__${locKey}`;
    const harvest = harvestByDateCenter.get(key);
    const exp = expenseBillsByDateCenter.get(key);
    return {
      harvestBillCount: harvest?.bills.length || 0,
      autoPurchasingKg: harvest?.totalKg || 0,
      autoPurchasingValue: harvest?.totalValue || 0,
      autoIceQty: exp?.iceQty || 0,
      autoIce: exp?.ice || 0,
      autoCommission: exp?.commission || 0,
      autoFuel: exp?.fuel || 0,
      autoMileage: exp?.mileage || 0,
      autoFood: exp?.food || 0,
      autoOtherOps: exp?.otherOps || 0,
      expenseBillCount: exp?.bills.length || 0,
      autoExpenseTotal: exp?.total || 0,
    };
  }, [formData.entry_date, formData.location_id, harvestByDateCenter, expenseBillsByDateCenter]);

  const handleOpenNewEntry = () => {
    setEditingRecordId(null);
    const defaultLoc =
      selectedCenterFilter !== 'all' && selectedCenterFilter !== 'unassigned'
        ? selectedCenterFilter
        : isCenterExpensesRestricted && assignedLocationIds.length > 0
          ? assignedLocationIds[0]
          : 'none';
    setFormData({
      entry_date: new Date().toISOString().split('T')[0],
      location_id: defaultLoc,
      balance: 0,
      transfer1: 0,
      transfer2: 0,
      transfer3: 0,
      ice_quantity: 0,
      ice: 0,
      commission: 0,
      fuel: 0,
      mileage: 0,
      food: 0,
      other_ops: 0,
      purchasing_kg: 0,
      purchasing_center: 0,
      other_purchasing: 0,
      capital: 0,
    });
    setReceipts([]);
    setIsDialogOpen(true);
  };

  const handleEditRowBudget = (row: MergedSheetRow) => {
    const m = row.manualRecord;
    setEditingRecordId(m?.id || null);
    setFormData({
      entry_date: row.entry_date,
      location_id: row.location_id || 'none',
      balance: Number(m?.balance) || 0,
      transfer1: Number(m?.transfer1) || 0,
      transfer2: Number(m?.transfer2) || 0,
      transfer3: Number(m?.transfer3) || 0,
      ice_quantity: Number(m?.ice_quantity) || 0,
      ice: Number(m?.ice) || 0,
      commission: Number(m?.commission) || 0,
      fuel: Number(m?.fuel) || 0,
      mileage: Number(m?.mileage) || 0,
      food: Number(m?.food) || 0,
      other_ops: Number(m?.other_ops) || 0,
      purchasing_kg: Number(m?.purchasing_kg) || 0,
      purchasing_center: Number(m?.purchasing_center) || 0,
      other_purchasing: Number(m?.other_purchasing) || 0,
      capital: Number(m?.capital) || 0,
    });
    setReceipts(
      (m?.receipts || []).map((rc) => ({
        id: rc.id,
        type: rc.type,
        category: rc.category,
        amount: rc.amount,
        file: null,
        preview: rc.fileUrl || '',
        fileUrl: rc.fileUrl,
      }))
    );
    setIsDialogOpen(true);
  };

  const handleAddReceipt = () => {
    setReceipts([
      ...receipts,
      { id: Math.random().toString(), type: 'Bill', category: 'Ice', amount: 0, file: null, preview: '' },
    ]);
  };

  const handleRemoveReceipt = (id: string) => {
    setReceipts(receipts.filter((r) => r.id !== id));
  };

  const handleReceiptChange = (id: string, field: string, value: any) => {
    setReceipts(receipts.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const handleCapture = async (id: string, blob: Blob, previewUrl: string) => {
    setReceipts((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, preview: previewUrl, file: new File([blob], 'receipt.jpg', { type: 'image/jpeg' }) } : r
      )
    );

    setIsUploading((prev) => ({ ...prev, [id]: true }));
    try {
      const uploadedUrl = await compressAndUploadBillImage(blob, 'receipt.jpg');
      setReceipts((prev) => prev.map((r) => (r.id === id ? { ...r, fileUrl: uploadedUrl } : r)));
      toast.success('Image uploaded successfully');
    } catch (err) {
      toast.error('Failed to upload image');
      console.error(err);
    } finally {
      setIsUploading((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleInputChange = (field: keyof typeof formData, value: string) => {
    setFormData((prev) => ({
      ...prev,
      [field]: field === 'entry_date' || field === 'location_id' ? value : Number(value) || 0,
    }));
  };

  const calculatedManualSpending = useMemo(() => {
    return (
      (formData.ice || 0) +
      (formData.commission || 0) +
      (formData.fuel || 0) +
      (formData.mileage || 0) +
      (formData.food || 0) +
      (formData.other_ops || 0) +
      (formData.purchasing_center || 0) +
      (formData.other_purchasing || 0)
    );
  }, [formData]);

  const calculatedCombinedSpending = useMemo(() => {
    return (
      calculatedManualSpending +
      dialogAutoPreview.autoExpenseTotal +
      dialogAutoPreview.autoPurchasingValue
    );
  }, [calculatedManualSpending, dialogAutoPreview]);

  const calculatedCombinedRemainder = useMemo(() => {
    const totalIncome = (formData.transfer1 || 0) + (formData.transfer2 || 0) + (formData.transfer3 || 0);
    return (formData.capital || 0) + totalIncome - calculatedCombinedSpending;
  }, [formData, calculatedCombinedSpending]);

  const handleSave = async () => {
    try {
      const locId = formData.location_id && formData.location_id !== 'none' ? formData.location_id : null;
      if (isCenterExpensesRestricted && (!locId || !assignedLocationIds.includes(locId))) {
        toast.error('Please select one of your assigned centers.');
        return;
      }
      const locName = locId ? locationNameMap.get(locId) || null : null;

      const payload = {
        entry_date: formData.entry_date || new Date().toISOString().split('T')[0],
        location_id: locId,
        location_name: locName,
        balance: formData.balance || 0,
        transfer1: formData.transfer1 || 0,
        transfer2: formData.transfer2 || 0,
        transfer3: formData.transfer3 || 0,
        ice_quantity: formData.ice_quantity || 0,
        ice: formData.ice || 0,
        commission: formData.commission || 0,
        fuel: formData.fuel || 0,
        mileage: formData.mileage || 0,
        food: formData.food || 0,
        other_ops: formData.other_ops || 0,
        purchasing_kg: formData.purchasing_kg || 0,
        purchasing_center: formData.purchasing_center || 0,
        other_purchasing: formData.other_purchasing || 0,
        capital: formData.capital || 0,
        spending: calculatedManualSpending,
        remainder: (formData.capital || 0) + (formData.transfer1 || 0) + (formData.transfer2 || 0) + (formData.transfer3 || 0) - calculatedManualSpending,
        receipts: receipts.map((r) => ({
          id: r.id,
          type: r.type,
          category: r.category,
          amount: r.amount,
          fileUrl: r.fileUrl,
        })),
        created_by: user?.id || null,
      };

      if (editingRecordId) {
        await updateExpense.mutateAsync({ id: editingRecordId, ...payload });
        toast.success('Center expense entry updated.');
      } else {
        await createExpense.mutateAsync(payload);
        toast.success('Center expense entry saved.');
      }

      setIsDialogOpen(false);
      setEditingRecordId(null);
      setReceipts([]);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save record.');
    }
  };

  const handleDeleteRecord = async (id: string) => {
    if (!confirm('Delete the manual budget/transfer entries for this row? (Auto-synced Bill Entry totals will remain.)')) return;
    try {
      await deleteExpense.mutateAsync(id);
      toast.success('Manual expense entry deleted.');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to delete record.');
    }
  };

  const exportFileSuffix =
    selectedCenterFilter === 'all'
      ? 'Center_Expenses_All'
      : `Center_Expenses_${selectedCenterLabel.replace(/[^a-zA-Z0-9]+/g, '_')}`;

  if (expensesLoading || billsLoading || expBillsLoading || scopeLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="animate-fade-in max-w-[1600px] mx-auto p-4 md:p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/40 pb-6">
        <div>
          <h1 className="text-3xl font-display font-bold bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent tracking-tight">
            Center Expenses Management
          </h1>
          <p className="text-muted-foreground mt-1">
            Auto-syncs daily Harvest Bill totals (KG &amp; Value) and Expense Bills (Ice, Commission, Fuel...) center-by-center.
          </p>
          {isCenterExpensesRestricted && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30 gap-1.5">
                <Shield className="h-3 w-3" />
                Showing only your assigned center{sortedLocations.length === 1 ? `: ${sortedLocations[0].name}` : 's'}
              </Badge>
              {sortedLocations.length === 0 && (
                <span className="text-xs text-destructive font-medium">
                  No center assigned to your profile yet. Please ask Admin to assign your center.
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="border-border/50 shadow-sm font-medium hidden sm:flex">
                <Download className="mr-2 h-4 w-4 text-primary" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onClick={() => {
                  if (filteredRecords.length === 0) {
                    toast.error('No expense records to export.');
                    return;
                  }
                  exportToCSV(filteredRecords, exportFileSuffix);
                }}
              >
                <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" />
                <span>Export as Excel / CSV</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  toast.promise(exportToPDF('center-expenses-report', exportFileSuffix), {
                    loading: 'Generating PDF...',
                    success: 'PDF Exported!',
                    error: 'Failed to export PDF',
                  })
                }
              >
                <FileText className="mr-2 h-4 w-4 text-rose-600" />
                <span>Export as PDF</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  toast.promise(captureAsImage('center-expenses-report', exportFileSuffix, false), {
                    loading: 'Generating Image...',
                    success: 'Image Exported!',
                    error: 'Failed to export image',
                  })
                }
              >
                <ImageIcon className="mr-2 h-4 w-4 text-blue-600" />
                <span>Download as Image</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  toast.promise(captureAsImage('center-expenses-report', exportFileSuffix, true), {
                    loading: 'Preparing WhatsApp Share...',
                    success: 'Ready to share!',
                    error: 'Failed to prepare share',
                  })
                }
              >
                <Share2 className="mr-2 h-4 w-4 text-green-600" />
                <span>Share via WhatsApp</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button onClick={handleOpenNewEntry} className="gradient-water text-white shadow-lg font-bold">
            <Plus className="h-4 w-4 mr-2" />
            New Entry
          </Button>
        </div>
      </div>

      {/* Center-wise Filter Card */}
      <Card className="border-border/60 shadow-sm">
        <CardContent className="pt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-primary" />
                Filter by Center
              </Label>
              <Select value={selectedCenterFilter} onValueChange={setSelectedCenterFilter}>
                <SelectTrigger className="h-10 font-semibold">
                  <SelectValue placeholder="All Centers" />
                </SelectTrigger>
                <SelectContent>
                  {(!isCenterExpensesRestricted || sortedLocations.length > 1) && (
                    <SelectItem value="all">
                      {isCenterExpensesRestricted ? 'All My Assigned Centers' : 'All Centers'} ({centerCounts.all || 0})
                    </SelectItem>
                  )}
                  {sortedLocations.map((loc) => (
                    <SelectItem key={loc.id} value={loc.id}>
                      {loc.name} ({centerCounts[loc.id] || 0})
                    </SelectItem>
                  ))}
                  {!isCenterExpensesRestricted && (centerCounts.unassigned || 0) > 0 && (
                    <SelectItem value="unassigned">
                      General / Unassigned ({centerCounts.unassigned})
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                From Date
              </Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                To Date
              </Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>

          {/* Quick Center Sheet Switcher Pills */}
          {sortedLocations.length > 0 && (!isCenterExpensesRestricted || sortedLocations.length > 1) && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40">
              <span className="text-xs font-semibold text-muted-foreground mr-1">Center Sheets:</span>
              <Button
                type="button"
                size="sm"
                variant={selectedCenterFilter === 'all' ? 'default' : 'outline'}
                className="h-7 text-xs rounded-full"
                onClick={() => setSelectedCenterFilter('all')}
              >
                {isCenterExpensesRestricted ? 'All My Centers' : 'All Centers'}
              </Button>
              {sortedLocations.map((loc) => (
                <Button
                  key={loc.id}
                  type="button"
                  size="sm"
                  variant={selectedCenterFilter === loc.id ? 'default' : 'outline'}
                  className="h-7 text-xs rounded-full gap-1.5"
                  onClick={() => setSelectedCenterFilter(loc.id)}
                >
                  <MapPin className="h-3 w-3" />
                  {loc.name}
                  {(centerCounts[loc.id] || 0) > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                      {centerCounts[loc.id]}
                    </Badge>
                  )}
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card id="center-expenses-report" className="border-none shadow-elevated bg-card/65 backdrop-blur-sm overflow-hidden">
        <CardHeader className="bg-muted/10 border-b border-border/40">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                Daily Expense Sheet {selectedCenterFilter !== 'all' ? `— ${selectedCenterLabel}` : ''}
              </CardTitle>
              <CardDescription>
                Harvest Bill totals (KG &amp; Value) and Expense Bills (Ice, Commission, Fuel, Food) auto-fill center-wise ({filteredRecords.length} daily sheets).
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 border-emerald-500/30 gap-1">
                <Sparkles className="h-3 w-3" />
                Live Auto-Synced from Bill Entry
              </Badge>
              {selectedCenterFilter !== 'all' && (
                <Badge className="bg-primary/15 text-primary border-primary/30 gap-1.5 px-3 py-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {selectedCenterLabel}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table className="whitespace-nowrap">
            <TableHeader className="bg-muted/30">
              <TableRow>
                <TableHead rowSpan={2} className="border-r font-bold align-middle">Date</TableHead>
                {selectedCenterFilter === 'all' && (
                  <TableHead rowSpan={2} className="border-r font-bold align-middle">Center</TableHead>
                )}
                <TableHead rowSpan={2} className="border-r font-bold align-middle">Balance</TableHead>
                <TableHead colSpan={3} className="border-r text-center font-bold bg-blue-500/10 text-blue-700 dark:text-blue-400">
                  Center Income
                </TableHead>
                <TableHead rowSpan={2} className="border-r font-bold align-middle text-center bg-rose-500/10 text-rose-700 dark:text-rose-400">
                  Ice Quantity
                </TableHead>
                <TableHead colSpan={6} className="border-r text-center font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400">
                  Center Operations
                </TableHead>
                <TableHead colSpan={3} className="border-r text-center font-bold bg-rose-500/10 text-rose-700 dark:text-rose-400">
                  Purchasing (Auto-Totaled)
                </TableHead>
                <TableHead colSpan={3} className="text-center font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                  Center Budget
                </TableHead>
                <TableHead rowSpan={2} className="border-l font-bold align-middle text-center">Actions</TableHead>
              </TableRow>
              <TableRow className="text-xs">
                {/* Income */}
                <TableHead className="font-semibold bg-blue-500/5">Transfer 1</TableHead>
                <TableHead className="font-semibold bg-blue-500/5">Transfer 2</TableHead>
                <TableHead className="border-r font-semibold bg-blue-500/5">Transfer 3</TableHead>
                {/* Operations */}
                <TableHead className="font-semibold bg-amber-500/5">Ice</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">Commission</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">Fuel</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">Vehicle / Transport</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">Food</TableHead>
                <TableHead className="border-r font-semibold bg-amber-500/5">Other</TableHead>
                {/* Purchasing */}
                <TableHead className="font-semibold bg-rose-500/5">KG</TableHead>
                <TableHead className="font-semibold bg-rose-500/5">Center (Rs.)</TableHead>
                <TableHead className="border-r font-semibold bg-rose-500/5">Other</TableHead>
                {/* Budget */}
                <TableHead className="font-semibold bg-emerald-500/5">Capital</TableHead>
                <TableHead className="font-semibold bg-emerald-500/5 text-destructive">Spending</TableHead>
                <TableHead className="font-bold bg-emerald-500/5">Remainder</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRecords.map((record) => (
                <TableRow key={record.rowKey} className="hover:bg-muted/50 transition-colors">
                  <TableCell className="border-r font-medium">{record.entry_date}</TableCell>
                  {selectedCenterFilter === 'all' && (
                    <TableCell className="border-r">
                      <Badge variant="outline" className="font-medium gap-1">
                        <MapPin className="h-3 w-3 text-primary" />
                        {record.location_name || 'General'}
                      </Badge>
                    </TableCell>
                  )}
                  <TableCell className="border-r text-right">{record.balance.toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-blue-500/5">{record.transfer1.toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-blue-500/5">{record.transfer2.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right bg-blue-500/5">{record.transfer3.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-center font-bold bg-rose-500/5">
                    {Number.isInteger(record.ice_quantity) ? record.ice_quantity : record.ice_quantity.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right bg-amber-500/5">{record.ice.toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5 font-medium text-violet-700 dark:text-violet-300">
                    {record.commission.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right bg-amber-500/5">{record.fuel.toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{record.mileage.toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{record.food.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right bg-amber-500/5">{record.other_ops.toLocaleString()}</TableCell>
                  <TableCell className="text-center font-bold bg-rose-500/5">
                    <div>{record.purchasing_kg.toFixed(2)}</div>
                    {record.harvestBillCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setBreakdownRow(record)}
                        className="text-[10px] font-semibold text-primary hover:underline"
                        title="View summed bills"
                      >
                        {record.harvestBillCount} {record.harvestBillCount === 1 ? 'bill' : 'bills'}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-semibold bg-rose-500/5">
                    {record.purchasing_center.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell className="border-r text-right bg-rose-500/5">{record.other_purchasing.toLocaleString()}</TableCell>
                  <TableCell className="text-right font-semibold bg-emerald-500/5">{record.capital.toLocaleString()}</TableCell>
                  <TableCell className="text-right font-bold text-destructive bg-emerald-500/5">
                    {record.spending.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell
                    className={`text-right font-bold bg-emerald-500/5 ${
                      record.remainder >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {record.remainder.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell className="border-l text-center">
                    <div className="flex items-center justify-center gap-1">
                      {(record.harvestBillCount > 0 || record.expenseBills.length > 0) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-primary"
                          onClick={() => setBreakdownRow(record)}
                          title="View Auto-Synced Bills Breakdown"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => handleEditRowBudget(record)}
                        title={record.manualRecordId ? 'Edit Budget / Manual Values' : 'Add Capital / Transfers for this day'}
                      >
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                      {record.manualRecordId && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => handleDeleteRecord(record.manualRecordId!)}
                          title="Delete Manual Entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {filteredRecords.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={selectedCenterFilter === 'all' ? 20 : 19}
                    className="h-24 text-center text-muted-foreground"
                  >
                    No expense entries or bills recorded {selectedCenterFilter !== 'all' ? `for ${selectedCenterLabel} ` : ''}yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {filteredRecords.length > 0 && (
              <TableFooter className="font-bold">
                <TableRow>
                  <TableCell className="border-r">TOTALS</TableCell>
                  {selectedCenterFilter === 'all' && <TableCell className="border-r"></TableCell>}
                  <TableCell className="border-r text-right">{sheetTotals.balance.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.transfer1.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.transfer2.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right">{sheetTotals.transfer3.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-center">{sheetTotals.ice_quantity.toFixed(2)}</TableCell>
                  <TableCell className="text-right">{sheetTotals.ice.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.commission.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.fuel.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.mileage.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.food.toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right">{sheetTotals.other_ops.toLocaleString()}</TableCell>
                  <TableCell className="text-center">
                    {sheetTotals.purchasing_kg.toFixed(2)}
                    {sheetTotals.harvestBillCount > 0 && (
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        ({sheetTotals.harvestBillCount} bills)
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {sheetTotals.purchasing_center.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell className="border-r text-right">{sheetTotals.other_purchasing.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{sheetTotals.capital.toLocaleString()}</TableCell>
                  <TableCell className="text-right text-destructive">
                    {sheetTotals.spending.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell className={`text-right ${sheetTotals.remainder >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {sheetTotals.remainder.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </TableCell>
                  <TableCell className="border-l"></TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </CardContent>
      </Card>

      {/* Submitted Bills & Receipts Viewer (includes Expense Bills submitted from Bill Entry + Manual Receipts) */}
      <Card className="border-none shadow-elevated bg-card/65 backdrop-blur-sm">
        <CardHeader className="bg-muted/10 border-b border-border/40">
          <CardTitle>Submitted Expense Bills &amp; Receipts</CardTitle>
          <CardDescription>
            View all uploaded expense bills (Ice, Commission, Fuel, Food...) submitted from Bill Entry &amp; Center Expenses
            {selectedCenterFilter !== 'all' ? ` (${selectedCenterLabel})` : ''}.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {filteredRecords.flatMap((record) =>
              (record.receipts || []).map((receipt) => (
                <Card key={`${record.rowKey}-${receipt.id}`} className="overflow-hidden shadow-sm border-border/50 hover:shadow-md transition-shadow">
                  <div className="aspect-[4/3] bg-muted/30 relative group">
                    {isValidImageUrl(receipt.fileUrl) ? (
                      <a href={receipt.fileUrl} target="_blank" rel="noreferrer" className="block w-full h-full">
                        <img
                          src={receipt.fileUrl}
                          alt={receipt.category}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      </a>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground">
                        <Receipt className="h-10 w-10 mb-2 opacity-20" />
                        <span className="text-sm font-medium">No Image</span>
                      </div>
                    )}
                    <div className="absolute top-2 right-2 flex gap-1.5">
                      {receipt.source === 'expense_bill' && (
                        <Badge className="bg-emerald-600 text-white text-[10px]">Bill Entry</Badge>
                      )}
                      <Badge className={receipt.type === 'Bill' ? 'bg-primary' : 'bg-accent'}>
                        {receipt.type}
                      </Badge>
                    </div>
                  </div>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-foreground truncate">{receipt.category}</p>
                        <p className="text-xs text-muted-foreground">Date: {record.entry_date}</p>
                        <p className="text-[11px] text-primary font-medium truncate">{record.location_name || 'General'}</p>
                        {receipt.officerName && (
                          <p className="text-[11px] text-muted-foreground truncate">Officer: {receipt.officerName}</p>
                        )}
                        {receipt.notes && (
                          <p className="text-[11px] text-muted-foreground italic truncate">{receipt.notes}</p>
                        )}
                      </div>
                      <p className="font-bold text-primary whitespace-nowrap">LKR {Number(receipt.amount).toLocaleString()}</p>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
            {filteredRecords.every((r) => !r.receipts || r.receipts.length === 0) && (
              <div className="col-span-full py-12 flex flex-col items-center justify-center text-muted-foreground bg-muted/5 rounded-xl border border-dashed border-border/50">
                <Inbox className="h-12 w-12 mb-3 opacity-20" />
                <p className="font-medium">No expense bills or receipts submitted yet.</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Auto-Synced Day Breakdown Dialog */}
      <Dialog open={!!breakdownRow} onOpenChange={(o) => !o && setBreakdownRow(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          {breakdownRow && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    {breakdownRow.location_name} — {breakdownRow.entry_date} Breakdown
                  </span>
                  <Badge variant="outline">
                    {breakdownRow.harvestBillCount} Harvest Bills • {breakdownRow.expenseBills.length} Expense Bills
                  </Badge>
                </DialogTitle>
                <DialogDescription>
                  Auto-summed from Bill Entry (Harvest Bills + Center Expense Bills).
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-6 py-2">
                {/* Harvest Bills */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Harvest Bills ({breakdownRow.harvestBillCount}) — Total: {breakdownRow.autoPurchasingKg.toFixed(2)} kg / Rs.{' '}
                    {breakdownRow.autoPurchasingValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </h4>
                  {breakdownRow.harvestBills.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-3">No harvest bills for this date &amp; center.</p>
                  ) : (
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Bill No</TableHead>
                            <TableHead>Reservoir</TableHead>
                            <TableHead>Fisherman / Supplier</TableHead>
                            <TableHead>Officer</TableHead>
                            <TableHead className="text-right">Qty (kg)</TableHead>
                            <TableHead className="text-right">Value (Rs.)</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {breakdownRow.harvestBills.map((b: any) => (
                            <TableRow key={b.id}>
                              <TableCell className="font-mono font-bold">#{b.bill_no}</TableCell>
                              <TableCell>{b.reservoirs?.name || '—'}</TableCell>
                              <TableCell>{b.supplier_name || '—'}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">{b.employees?.full_name || '—'}</TableCell>
                              <TableCell className="text-right font-mono">{Number(b.computedKg || 0).toFixed(2)}</TableCell>
                              <TableCell className="text-right font-mono font-semibold">
                                {Number(b.total || 0).toLocaleString()}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>

                {/* Expense Bills */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Expense Bills ({breakdownRow.expenseBills.length}) — Total: Rs.{' '}
                    {breakdownRow.autoExpenseTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </h4>
                  {breakdownRow.expenseBills.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-3">No expense bills submitted for this date &amp; center.</p>
                  ) : (
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Category</TableHead>
                            <TableHead>Officer</TableHead>
                            <TableHead>Bill No / Notes</TableHead>
                            <TableHead className="text-right">Ice Qty</TableHead>
                            <TableHead className="text-right">Amount (Rs.)</TableHead>
                            <TableHead className="text-center">Photo</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {breakdownRow.expenseBills.map((eb) => (
                            <TableRow key={eb.id}>
                              <TableCell>
                                <Badge variant="outline" className="font-bold">{eb.category}</Badge>
                              </TableCell>
                              <TableCell className="text-xs">{eb.field_officer_name || eb.employees?.full_name || '—'}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {[eb.bill_no ? `#${eb.bill_no}` : null, eb.notes].filter(Boolean).join(' • ') || '—'}
                              </TableCell>
                              <TableCell className="text-right font-mono">{eb.ice_quantity > 0 ? eb.ice_quantity : '—'}</TableCell>
                              <TableCell className="text-right font-mono font-bold">
                                {Number(eb.amount).toLocaleString()}
                              </TableCell>
                              <TableCell className="text-center">
                                {isValidImageUrl(eb.photo_url) ? (
                                  <a
                                    href={eb.photo_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs text-primary underline font-semibold"
                                  >
                                    View
                                  </a>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Add / Edit Manual Center Expense & Budget Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto p-0 border-none shadow-2xl rounded-2xl">
          <div className="bg-primary p-6 text-primary-foreground">
            <DialogTitle className="text-2xl font-display font-bold">
              {editingRecordId ? 'Edit Center Expense & Budget' : 'Add Center Expense / Budget Entry'}
            </DialogTitle>
            <DialogDescription className="text-primary-foreground/80 mt-1">
              Enter center income (transfers), capital, balance, and any extra manual operations. Bill Entry totals are added automatically without double-counting.
            </DialogDescription>
          </div>

          <div className="p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Center / Location</Label>
                <Select
                  value={formData.location_id}
                  onValueChange={(v) => handleInputChange('location_id', v)}
                >
                  <SelectTrigger className="font-semibold">
                    <SelectValue placeholder="Select Center" />
                  </SelectTrigger>
                  <SelectContent>
                    {!isCenterExpensesRestricted && (
                      <SelectItem value="none">General / Unassigned</SelectItem>
                    )}
                    {sortedLocations.map((loc) => (
                      <SelectItem key={loc.id} value={loc.id}>
                        {loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Date</Label>
                <Input
                  type="date"
                  value={formData.entry_date}
                  onChange={(e) => handleInputChange('entry_date', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Balance</Label>
                <Input
                  type="number"
                  value={formData.balance}
                  onChange={(e) => handleInputChange('balance', e.target.value)}
                />
              </div>
            </div>

            {/* Auto-Synced Totals Preview Banner */}
            {(dialogAutoPreview.harvestBillCount > 0 || dialogAutoPreview.expenseBillCount > 0) && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-xs space-y-1.5">
                <p className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" />
                  Auto-Synced from Bill Entry for this Date &amp; Center (already included — no need to re-enter below):
                </p>
                <div className="flex flex-wrap gap-4 text-foreground">
                  {dialogAutoPreview.harvestBillCount > 0 && (
                    <span>
                      <strong>Harvest Bills ({dialogAutoPreview.harvestBillCount}):</strong>{' '}
                      {dialogAutoPreview.autoPurchasingKg.toFixed(2)} kg / Rs.{' '}
                      {dialogAutoPreview.autoPurchasingValue.toLocaleString()}
                    </span>
                  )}
                  {dialogAutoPreview.expenseBillCount > 0 && (
                    <span>
                      <strong>Expense Bills ({dialogAutoPreview.expenseBillCount}):</strong> Rs.{' '}
                      {dialogAutoPreview.autoExpenseTotal.toLocaleString()} (Ice: {dialogAutoPreview.autoIce.toLocaleString()}, Comm:{' '}
                      {dialogAutoPreview.autoCommission.toLocaleString()}, Fuel: {dialogAutoPreview.autoFuel.toLocaleString()})
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {/* Income */}
              <div className="border rounded-xl p-4 bg-blue-500/5 border-blue-500/20 space-y-4">
                <h4 className="font-bold text-blue-700 dark:text-blue-400 border-b border-blue-500/20 pb-2">Center Income</h4>
                <div className="space-y-2"><Label>Transfer 1</Label><Input type="number" value={formData.transfer1} onChange={(e) => handleInputChange('transfer1', e.target.value)} /></div>
                <div className="space-y-2"><Label>Transfer 2</Label><Input type="number" value={formData.transfer2} onChange={(e) => handleInputChange('transfer2', e.target.value)} /></div>
                <div className="space-y-2"><Label>Transfer 3</Label><Input type="number" value={formData.transfer3} onChange={(e) => handleInputChange('transfer3', e.target.value)} /></div>
              </div>

              {/* Manual Extra Operations */}
              <div className="border rounded-xl p-4 bg-amber-500/5 border-amber-500/20 space-y-3">
                <h4 className="font-bold text-amber-700 dark:text-amber-400 border-b border-amber-500/20 pb-2">Manual Operations (Extra)</h4>
                <div className="space-y-1.5"><Label>Ice Qty</Label><Input type="number" value={formData.ice_quantity} onChange={(e) => handleInputChange('ice_quantity', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Ice Exp</Label><Input type="number" value={formData.ice} onChange={(e) => handleInputChange('ice', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Commission</Label><Input type="number" value={formData.commission} onChange={(e) => handleInputChange('commission', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Fuel</Label><Input type="number" value={formData.fuel} onChange={(e) => handleInputChange('fuel', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Vehicle / Transport</Label><Input type="number" value={formData.mileage} onChange={(e) => handleInputChange('mileage', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Food</Label><Input type="number" value={formData.food} onChange={(e) => handleInputChange('food', e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Other</Label><Input type="number" value={formData.other_ops} onChange={(e) => handleInputChange('other_ops', e.target.value)} /></div>
              </div>

              {/* Manual Extra Purchasing */}
              <div className="border rounded-xl p-4 bg-rose-500/5 border-rose-500/20 space-y-4">
                <h4 className="font-bold text-rose-700 dark:text-rose-400 border-b border-rose-500/20 pb-2">Purchasing (Manual Extra)</h4>
                <div className="space-y-2"><Label>Extra Purchasing KG</Label><Input type="number" value={formData.purchasing_kg} onChange={(e) => handleInputChange('purchasing_kg', e.target.value)} /></div>
                <div className="space-y-2"><Label>Extra Center (Rs.)</Label><Input type="number" value={formData.purchasing_center} onChange={(e) => handleInputChange('purchasing_center', e.target.value)} /></div>
                <div className="space-y-2"><Label>Other</Label><Input type="number" value={formData.other_purchasing} onChange={(e) => handleInputChange('other_purchasing', e.target.value)} /></div>
              </div>

              {/* Budget & Totals */}
              <div className="border rounded-xl p-4 bg-emerald-500/5 border-emerald-500/20 space-y-4">
                <h4 className="font-bold text-emerald-700 dark:text-emerald-400 border-b border-emerald-500/20 pb-2">Center Budget</h4>
                <div className="space-y-2"><Label>Capital</Label><Input type="number" value={formData.capital} onChange={(e) => handleInputChange('capital', e.target.value)} /></div>

                <div className="mt-8 p-4 bg-background border rounded-xl space-y-3 shadow-inner">
                  <div className="flex justify-between items-center text-sm">
                    <span className="font-bold text-muted-foreground">Total Spending</span>
                    <span className="font-mono text-destructive font-bold">{calculatedCombinedSpending.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t pt-2">
                    <span className="font-bold text-muted-foreground">Remainder</span>
                    <span className="font-mono text-emerald-600 font-bold text-lg">{calculatedCombinedRemainder.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Expense Bills & Receipts */}
              <div className="md:col-span-4 border rounded-xl p-4 bg-slate-50/50 border-slate-200 dark:bg-slate-900/50 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="font-bold text-slate-700 dark:text-slate-300">Additional Bills &amp; Receipts</h4>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddReceipt} className="h-8 text-xs font-bold border-2">
                    <Plus className="h-3 w-3 mr-1" /> Add Bill
                  </Button>
                </div>

                {receipts.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground bg-background rounded-lg border-2 border-dashed">
                    <Camera className="h-8 w-8 mx-auto mb-2 opacity-20" />
                    <p className="text-sm font-medium">No extra manual bills attached</p>
                    <p className="text-xs">Expense bills submitted from Bill Entry appear automatically.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {receipts.map((receipt) => (
                      <div key={receipt.id} className="flex flex-col sm:flex-row gap-3 items-start sm:items-center bg-background p-3 rounded-lg border-2 shadow-sm">
                        <div className="w-full sm:w-[20%]">
                          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1 block">Type</Label>
                          <select
                            className="flex h-10 w-full rounded-md border-2 border-input bg-background px-3 py-2 text-sm font-bold"
                            value={receipt.type || 'Bill'}
                            onChange={(e) => handleReceiptChange(receipt.id, 'type', e.target.value)}
                          >
                            <option value="Bill">Bill</option>
                            <option value="Receipt">Receipt</option>
                          </select>
                        </div>
                        <div className="w-full sm:w-[25%]">
                          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1 block">Category</Label>
                          <select
                            className="flex h-10 w-full rounded-md border-2 border-input bg-background px-3 py-2 text-sm font-bold"
                            value={receipt.category}
                            onChange={(e) => handleReceiptChange(receipt.id, 'category', e.target.value)}
                          >
                            <option value="Ice">Ice</option>
                            <option value="Commission">Commission</option>
                            <option value="Fuel">Fuel</option>
                            <option value="Service Bill">Service Bill</option>
                            <option value="Food">Food</option>
                            <option value="Rent">Rent</option>
                            <option value="Electricity">Electricity</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div className="w-full sm:w-[20%]">
                          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1 block">Amount</Label>
                          <Input
                            type="number"
                            placeholder="0.00"
                            className="font-bold border-2"
                            value={receipt.amount || ''}
                            onChange={(e) => handleReceiptChange(receipt.id, 'amount', Number(e.target.value))}
                          />
                        </div>
                        <div className="w-full sm:w-[35%] flex items-end gap-2">
                          <div className="flex-1">
                            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1 block">Photo</Label>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                className="flex-1 h-10 border-2 bg-muted/50 hover:bg-muted transition-colors text-sm font-bold"
                                onClick={() => setCameraOpenFor(receipt.id)}
                                disabled={isUploading[receipt.id]}
                              >
                                {isUploading[receipt.id] ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Camera className="h-4 w-4 mr-2" />}
                                {isUploading[receipt.id] ? 'Uploading...' : receipt.preview ? 'Retake' : 'Camera'}
                              </Button>
                              {receipt.preview && (
                                <div className="h-10 w-10 shrink-0 border-2 rounded overflow-hidden relative">
                                  <img src={receipt.preview} alt="Receipt" className="h-full w-full object-cover" />
                                </div>
                              )}
                            </div>
                          </div>
                          <Button type="button" variant="ghost" size="icon" onClick={() => handleRemoveReceipt(receipt.id)} className="h-10 w-10 border-2 text-destructive hover:bg-destructive/10 shrink-0">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="p-4 bg-muted/20 border-t gap-2 sm:gap-0">
            <Button type="button" variant="ghost" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSave}
              disabled={createExpense.isPending || updateExpense.isPending}
              className="gradient-water text-white font-bold px-8"
            >
              {(createExpense.isPending || updateExpense.isPending) ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              {editingRecordId ? 'Update Record' : 'Save Record'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CameraCapture
        open={!!cameraOpenFor}
        onClose={() => setCameraOpenFor(null)}
        onCapture={(blob, previewUrl) => {
          if (cameraOpenFor) handleCapture(cameraOpenFor, blob, previewUrl);
        }}
      />
    </div>
  );
}
