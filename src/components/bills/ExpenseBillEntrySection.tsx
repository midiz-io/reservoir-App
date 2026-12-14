import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Camera,
  CheckCircle2,
  Coins,
  FileImage,
  Fuel,
  Loader2,
  MapPin,
  Receipt,
  Save,
  ThermometerSnowflake,
  Trash2,
  Truck,
  Upload,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useEmployees } from '@/hooks/useEmployees';
import { useLocations } from '@/hooks/useLocations';
import {
  EXPENSE_BILL_CATEGORIES,
  ExpenseBillCategory,
  useCreateExpenseBill,
  useDeleteExpenseBill,
  useExpenseBills,
} from '@/hooks/useExpenseBills';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { CameraCapture } from '@/components/ui/camera-capture';
import { cn } from '@/lib/utils';

const CATEGORY_META: Record<
  ExpenseBillCategory,
  { label: string; icon: any; colorClass: string; badgeClass: string }
> = {
  Ice: {
    label: 'Ice',
    icon: ThermometerSnowflake,
    colorClass: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    badgeClass: 'bg-sky-500/15 text-sky-700 border-sky-500/30',
  },
  Commission: {
    label: 'Commission',
    icon: Coins,
    colorClass: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300',
    badgeClass: 'bg-violet-500/15 text-violet-700 border-violet-500/30',
  },
  Fuel: {
    label: 'Fuel',
    icon: Fuel,
    colorClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    badgeClass: 'bg-amber-500/15 text-amber-700 border-amber-500/30',
  },
  'Vehicle / Transport': {
    label: 'Vehicle / Transport',
    icon: Truck,
    colorClass: 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    badgeClass: 'bg-orange-500/15 text-orange-700 border-orange-500/30',
  },
  Food: {
    label: 'Food',
    icon: Utensils,
    colorClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
  },
  Other: {
    label: 'Other',
    icon: Wallet,
    colorClass: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    badgeClass: 'bg-slate-500/15 text-slate-700 border-slate-500/30',
  },
};

const compressAndUploadBlob = (fileOrBlob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(fileOrBlob);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 1200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_DIM) {
            height *= MAX_DIM / width;
            width = MAX_DIM;
          }
        } else if (height > MAX_DIM) {
          width *= MAX_DIM / height;
          height = MAX_DIM;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              reject(new Error('Failed to compress image'));
              return;
            }
            try {
              const formData = new FormData();
              formData.append('file', blob, 'expense_bill.jpg');
              const res = await fetch('https://img.geekhirusha.com/upload.php', {
                method: 'POST',
                body: formData,
              });
              const text = await res.text();
              try {
                const json = JSON.parse(text);
                resolve(json.url || json.fileUrl || text);
              } catch {
                resolve(text);
              }
            } catch (err) {
              reject(err);
            }
          },
          'image/jpeg',
          0.75
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

export function ExpenseBillEntrySection() {
  const { user, userRole } = useAuth();
  const { data: employees, isLoading: employeesLoading } = useEmployees();
  const { data: locations, isLoading: locationsLoading } = useLocations();
  const { data: expenseBills, isLoading: billsLoading } = useExpenseBills();
  const createExpenseBill = useCreateExpenseBill();
  const deleteExpenseBill = useDeleteExpenseBill();

  const [entryDate, setEntryDate] = useState(new Date().toISOString().split('T')[0]);
  const [fieldOfficerId, setFieldOfficerId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [category, setCategory] = useState<ExpenseBillCategory>('Ice');
  const [billType, setBillType] = useState<'Bill' | 'Receipt'>('Bill');
  const [amount, setAmount] = useState('');
  const [iceQuantity, setIceQuantity] = useState('');
  const [billNo, setBillNo] = useState('');
  const [notes, setNotes] = useState('');

  // Photo state
  const [photoPreview, setPhotoPreview] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  // History filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyDate, setHistoryDate] = useState('');

  // Auto-select logged-in Field Officer and their assigned Center
  useEffect(() => {
    if (!employees || !user) return;
    if (userRole === 'employee' && !fieldOfficerId) {
      const ownEmp = employees.find((e) => e.user_id === user.id);
      if (ownEmp) {
        setFieldOfficerId(ownEmp.id);
        if (!locationId && ownEmp.assigned_locations?.length) {
          setLocationId(ownEmp.assigned_locations[0]);
        }
      }
    }
  }, [employees, user, userRole, fieldOfficerId, locationId]);

  const locationOptions = useMemo(() => {
    return [...(locations || [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((l) => ({ label: l.name, value: l.id }));
  }, [locations]);

  const officerOptions = useMemo(() => {
    const locMap = new Map<string, string>();
    (locations || []).forEach((l) => locMap.set(l.id, l.name));

    return (employees || [])
      .filter((e) => e.status !== 'inactive' && e.role !== 'packing_staff')
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
      .map((e) => {
        const locNames = (e.assigned_locations || [])
          .map((id) => locMap.get(id))
          .filter(Boolean);
        return {
          label: locNames.length > 0 ? `${e.full_name} (${locNames.join(', ')})` : e.full_name,
          value: e.id,
        };
      });
  }, [employees, locations]);

  const handleOfficerChange = (nextOfficerId: string) => {
    setFieldOfficerId(nextOfficerId);
    const emp = employees?.find((e) => e.id === nextOfficerId);
    if (emp?.assigned_locations?.length) {
      setLocationId(emp.assigned_locations[0]);
    }
  };

  const handleUploadPhoto = async (blob: Blob, previewUrl?: string) => {
    if (previewUrl) {
      setPhotoPreview(previewUrl);
    } else {
      setPhotoPreview(URL.createObjectURL(blob));
    }
    setIsUploadingPhoto(true);
    try {
      const uploaded = await compressAndUploadBlob(blob);
      setPhotoUrl(uploaded);
      toast.success('Expense bill photo uploaded!');
    } catch (err) {
      console.error(err);
      toast.error('Failed to upload photo. Please try again.');
      setPhotoUrl('');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const clearPhoto = () => {
    setPhotoPreview('');
    setPhotoUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationId) {
      toast.error('Please select a Center / Location so this expense auto-fills center-wise.');
      return;
    }
    const amtNum = Number(amount);
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      toast.error('Please enter a valid expense amount greater than 0.');
      return;
    }
    if (isUploadingPhoto) {
      toast.info('Please wait for the photo upload to finish.');
      return;
    }

    const loc = locations?.find((l) => l.id === locationId);
    const emp = employees?.find((e) => e.id === fieldOfficerId);

    try {
      await createExpenseBill.mutateAsync({
        entry_date: entryDate,
        location_id: locationId,
        location_name: loc?.name || null,
        field_officer_employee_id: fieldOfficerId || null,
        field_officer_name: emp?.full_name || null,
        category,
        bill_type: billType,
        amount: amtNum,
        ice_quantity: category === 'Ice' ? Number(iceQuantity) || 0 : 0,
        bill_no: billNo.trim() || null,
        notes: notes.trim() || null,
        photo_url: photoUrl || null,
        created_by: user?.id || null,
      });

      toast.success(
        `${category} bill (Rs. ${amtNum.toLocaleString()}) saved & synced to ${loc?.name || 'Center'} Expenses!`
      );

      // Reset form fields for quick next entry (keep date, officer, and center!)
      setAmount('');
      setIceQuantity('');
      setBillNo('');
      setNotes('');
      clearPhoto();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save expense bill');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this expense bill?')) return;
    try {
      await deleteExpenseBill.mutateAsync(id);
      toast.success('Expense bill deleted.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete expense bill');
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];

  const todaySummary = useMemo(() => {
    const todayRows = (expenseBills || []).filter((b) => b.entry_date === todayStr);
    const total = todayRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return { count: todayRows.length, total };
  }, [expenseBills, todayStr]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return (expenseBills || []).filter((b) => {
      if (historyDate && b.entry_date !== historyDate) return false;
      if (q) {
        const matchCat = (b.category || '').toLowerCase().includes(q);
        const matchLoc = (b.location_name || b.locations?.name || '').toLowerCase().includes(q);
        const matchOff = (b.field_officer_name || b.employees?.full_name || '').toLowerCase().includes(q);
        const matchNo = (b.bill_no || '').toLowerCase().includes(q);
        const matchNotes = (b.notes || '').toLowerCase().includes(q);
        if (!matchCat && !matchLoc && !matchOff && !matchNo && !matchNotes) return false;
      }
      return true;
    });
  }, [expenseBills, historySearch, historyDate]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Main Expense Bill Entry Form */}
      <div className="lg:col-span-2">
        <Card className="border-primary/20 shadow-sm">
          <CardHeader className="border-b bg-muted/20">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <CardTitle className="text-lg font-bold flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  Center Expense Bill Entry
                </CardTitle>
                <CardDescription>
                  Enter Ice, Commission, Fuel, Food &amp; other bills with photos — automatically fills into Center Expenses center-wise.
                </CardDescription>
              </div>
              <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 border-emerald-500/30 font-semibold">
                Auto-syncs to Center Expenses
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Officer, Center & Date */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl border bg-muted/10">
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Field Officer</Label>
                  <SearchableSelect
                    options={officerOptions}
                    value={fieldOfficerId}
                    onValueChange={handleOfficerChange}
                    placeholder={employeesLoading ? 'Loading...' : 'Select officer...'}
                    disabled={employeesLoading}
                    className="bg-background"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase text-muted-foreground">Center / Location *</Label>
                  <SearchableSelect
                    options={locationOptions}
                    value={locationId}
                    onValueChange={setLocationId}
                    placeholder={locationsLoading ? 'Loading...' : 'Select center...'}
                    disabled={locationsLoading}
                    className="bg-background"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="exp_date" className="text-xs font-bold uppercase text-muted-foreground">
                    Bill Date *
                  </Label>
                  <Input
                    id="exp_date"
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    required
                    className="bg-background"
                  />
                </div>
              </div>

              {/* Expense Category Selector Pills */}
              <div className="space-y-2.5">
                <Label className="text-xs font-bold uppercase text-muted-foreground">
                  Expense Category *
                </Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {EXPENSE_BILL_CATEGORIES.map((cat) => {
                    const meta = CATEGORY_META[cat];
                    const Icon = meta.icon;
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={cn(
                          'flex items-center gap-2.5 p-3 rounded-xl border-2 text-left font-bold text-sm transition-all',
                          active
                            ? `${meta.colorClass} shadow-sm scale-[1.01]`
                            : 'border-border bg-background hover:bg-muted/40 text-muted-foreground'
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Amount, Ice Qty (conditional), Bill Type & Bill No */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="exp_amount" className="text-xs font-bold uppercase text-muted-foreground">
                    Amount (LKR) *
                  </Label>
                  <Input
                    id="exp_amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 2500.00"
                    className="h-12 text-lg font-mono font-bold"
                    required
                  />
                </div>

                {category === 'Ice' && (
                  <div className="space-y-2">
                    <Label htmlFor="exp_ice_qty" className="text-xs font-bold uppercase text-muted-foreground">
                      Ice Quantity
                    </Label>
                    <Input
                      id="exp_ice_qty"
                      type="number"
                      min="0"
                      step="0.25"
                      value={iceQuantity}
                      onChange={(e) => setIceQuantity(e.target.value)}
                      placeholder="e.g. 5"
                      className="h-12 font-mono font-bold"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="exp_type" className="text-xs font-bold uppercase text-muted-foreground">
                    Type
                  </Label>
                  <select
                    id="exp_type"
                    value={billType}
                    onChange={(e) => setBillType(e.target.value as 'Bill' | 'Receipt')}
                    className="flex h-12 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-semibold"
                  >
                    <option value="Bill">Bill</option>
                    <option value="Receipt">Receipt</option>
                  </select>
                </div>

                <div className={cn('space-y-2', category === 'Ice' ? 'sm:col-span-2 md:col-span-4' : '')}>
                  <Label htmlFor="exp_bill_no" className="text-xs font-bold uppercase text-muted-foreground">
                    Bill / Voucher No (Optional)
                  </Label>
                  <Input
                    id="exp_bill_no"
                    value={billNo}
                    onChange={(e) => setBillNo(e.target.value)}
                    placeholder="e.g. ICE-1024"
                    className="h-12 font-mono"
                  />
                </div>
              </div>

              {/* Photo Capture / File Upload */}
              <div className="space-y-3 p-4 rounded-xl border-2 border-dashed border-primary/25 bg-primary/5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <Label className="text-sm font-bold flex items-center gap-1.5">
                      <FileImage className="h-4 w-4 text-primary" />
                      Bill / Receipt Photo
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Capture using camera or upload from gallery — appears automatically in Center Expenses.
                    </p>
                  </div>
                  {photoUrl && !isUploadingPhoto && (
                    <Badge className="bg-emerald-600 text-white gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Photo Ready
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsCameraOpen(true)}
                    disabled={isUploadingPhoto}
                    className="h-11 font-bold border-2 bg-background"
                  >
                    {isUploadingPhoto ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4 mr-2 text-primary" />
                    )}
                    {isUploadingPhoto ? 'Uploading...' : 'Take Photo'}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={isUploadingPhoto}
                    className="relative h-11 font-bold border-2 bg-background"
                  >
                    <Upload className="h-4 w-4 mr-2 text-primary" />
                    Choose from Gallery
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleUploadPhoto(file);
                        }
                        e.target.value = '';
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </Button>

                  {photoPreview && (
                    <div className="relative h-16 w-20 rounded-lg overflow-hidden border-2 border-primary/40 shadow-sm">
                      <img
                        src={photoPreview}
                        alt="Expense bill preview"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={clearPhoto}
                        className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full p-0.5 hover:bg-destructive"
                        title="Remove photo"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <Label htmlFor="exp_notes" className="text-xs font-bold uppercase text-muted-foreground">
                  Remarks / Description (Optional)
                </Label>
                <Textarea
                  id="exp_notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="e.g. 5 ice blocks from Vavuniya plant, Diesel for lorry..."
                />
              </div>

              <Button
                type="submit"
                disabled={createExpenseBill.isPending || isUploadingPhoto}
                className="w-full h-13 text-base font-bold gradient-water shadow-lg"
              >
                {createExpenseBill.isPending ? (
                  <>
                    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                    Saving Expense Bill...
                  </>
                ) : (
                  <>
                    <Save className="h-5 w-5 mr-2" />
                    Save {category} Expense Bill
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Right Column: Today Summary & Recent Expense Bills */}
      <div className="space-y-4">
        <Card className="border-primary/20 bg-gradient-to-br from-primary/10 to-transparent">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                Today&apos;s Expense Bills
              </p>
              <p className="text-2xl font-black text-primary mt-1">
                Rs. {todaySummary.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {todaySummary.count} expense bill{todaySummary.count === 1 ? '' : 's'} submitted today
              </p>
            </div>
            <Receipt className="h-7 w-7 text-primary opacity-80" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Recent Expense Bills</CardTitle>
            <CardDescription>Auto-synced center-wise to Center Expenses.</CardDescription>
            <div className="mt-2 space-y-2">
              <Input
                placeholder="Search category, center, officer..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="h-8 text-xs"
              />
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={historyDate}
                  onChange={(e) => setHistoryDate(e.target.value)}
                  className="h-8 text-xs flex-1"
                />
                {(historyDate || historySearch) && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => {
                      setHistoryDate('');
                      setHistorySearch('');
                    }}
                    className="h-6 p-0 text-[11px]"
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {billsLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading...
              </div>
            ) : filteredHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No expense bills recorded yet.
              </p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredHistory.slice(0, 25).map((bill) => {
                  const meta =
                    CATEGORY_META[bill.category as ExpenseBillCategory] || CATEGORY_META.Other;
                  const centerLabel = bill.location_name || bill.locations?.name || 'Unassigned';
                  return (
                    <div
                      key={bill.id}
                      className="flex items-start justify-between gap-2.5 rounded-xl border bg-card/60 p-3 shadow-sm"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {bill.photo_url ? (
                          <a
                            href={bill.photo_url}
                            target="_blank"
                            rel="noreferrer"
                            className="h-12 w-12 rounded-lg overflow-hidden border shrink-0 block"
                            title="View bill photo"
                          >
                            <img
                              src={bill.photo_url}
                              alt={bill.category}
                              className="h-full w-full object-cover"
                            />
                          </a>
                        ) : (
                          <div className="h-12 w-12 rounded-lg border bg-muted/40 flex items-center justify-center shrink-0">
                            <Receipt className="h-5 w-5 text-muted-foreground/50" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant="outline" className={cn('text-[10px] px-1.5 py-0 font-bold', meta.badgeClass)}>
                              {bill.category}
                            </Badge>
                            {bill.ice_quantity > 0 && (
                              <span className="text-[10px] font-mono text-sky-600 font-semibold">
                                Qty: {bill.ice_quantity}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-foreground flex items-center gap-1 mt-1 truncate">
                            <MapPin className="h-3 w-3 text-primary shrink-0" />
                            <span className="truncate">{centerLabel}</span>
                          </p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            {bill.entry_date}
                            {bill.bill_no ? ` • #${bill.bill_no}` : ''}
                          </p>
                          {bill.notes && (
                            <p className="text-[10px] text-muted-foreground italic truncate mt-0.5">
                              {bill.notes}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="text-xs font-black text-primary font-mono">
                          Rs. {Number(bill.amount).toLocaleString()}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-destructive hover:bg-destructive/10"
                          onClick={() => handleDelete(bill.id)}
                          title="Delete Expense Bill"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <CameraCapture
        open={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(blob, previewUrl) => handleUploadPhoto(blob, previewUrl)}
      />
    </div>
  );
}
