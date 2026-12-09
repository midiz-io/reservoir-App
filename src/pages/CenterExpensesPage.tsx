import { useState, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
import { useAuth } from '@/context/AuthContext';
import { useLocations } from '@/hooks/useLocations';
import {
  useCenterExpenses,
  useCreateCenterExpense,
  useDeleteCenterExpense,
  CenterExpenseRecord,
} from '@/hooks/useCenterExpenses';

export default function CenterExpensesPage() {
  const { user } = useAuth();
  const { data: locations } = useLocations();
  const { data: dbRecords, isLoading } = useCenterExpenses();
  const createExpense = useCreateCenterExpense();
  const deleteExpense = useDeleteCenterExpense();

  const [selectedCenterFilter, setSelectedCenterFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const [formData, setFormData] = useState({
    entry_date: new Date().toISOString().split('T')[0],
    location_id: 'none',
    balance: 0,
    transfer1: 0,
    transfer2: 0,
    transfer3: 0,
    ice_quantity: 0,
    ice: 0,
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
    return [...(locations || [])].sort((a, b) => a.name.localeCompare(b.name));
  }, [locations]);

  const locationNameMap = useMemo(() => {
    const map = new Map<string, string>();
    (locations || []).forEach((l) => map.set(l.id, l.name));
    return map;
  }, [locations]);

  const allRecords = useMemo<CenterExpenseRecord[]>(() => {
    return (dbRecords || []).map((r) => ({
      ...r,
      location_name:
        r.locations?.name ||
        (r.location_id ? locationNameMap.get(r.location_id) : null) ||
        r.location_name ||
        'General',
    }));
  }, [dbRecords, locationNameMap]);

  const filteredRecords = useMemo(() => {
    return allRecords.filter((rec) => {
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
  }, [allRecords, selectedCenterFilter, startDate, endDate]);

  const selectedCenterLabel = useMemo(() => {
    if (selectedCenterFilter === 'all') return 'All Centers';
    if (selectedCenterFilter === 'unassigned') return 'General / Unassigned';
    return locationNameMap.get(selectedCenterFilter) || 'Selected Center';
  }, [selectedCenterFilter, locationNameMap]);

  const centerCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allRecords.length };
    allRecords.forEach((r) => {
      const key = r.location_id || 'unassigned';
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [allRecords]);

  const handleOpenNewEntry = () => {
    setFormData({
      entry_date: new Date().toISOString().split('T')[0],
      location_id:
        selectedCenterFilter !== 'all' && selectedCenterFilter !== 'unassigned'
          ? selectedCenterFilter
          : 'none',
      balance: 0,
      transfer1: 0,
      transfer2: 0,
      transfer3: 0,
      ice_quantity: 0,
      ice: 0,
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
      const fd = new FormData();
      fd.append('file', blob, 'receipt.jpg');

      const response = await fetch('https://img.geekhirusha.com/upload.php', {
        method: 'POST',
        body: fd,
      });

      const text = await response.text();
      let uploadedUrl = text;
      try {
        const json = JSON.parse(text);
        if (json.url) uploadedUrl = json.url;
        else if (json.fileUrl) uploadedUrl = json.fileUrl;
      } catch {
        // plain text
      }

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

  const calculatedSpending = useMemo(() => {
    return (
      (formData.ice || 0) +
      (formData.fuel || 0) +
      (formData.mileage || 0) +
      (formData.food || 0) +
      (formData.other_ops || 0) +
      (formData.purchasing_center || 0) +
      (formData.other_purchasing || 0)
    );
  }, [formData]);

  const calculatedRemainder = useMemo(() => {
    const totalIncome = (formData.transfer1 || 0) + (formData.transfer2 || 0) + (formData.transfer3 || 0);
    return (formData.capital || 0) + totalIncome - calculatedSpending;
  }, [formData, calculatedSpending]);

  const handleSave = async () => {
    try {
      const locId = formData.location_id && formData.location_id !== 'none' ? formData.location_id : null;
      const locName = locId ? locationNameMap.get(locId) || null : null;

      await createExpense.mutateAsync({
        entry_date: formData.entry_date || new Date().toISOString().split('T')[0],
        location_id: locId,
        location_name: locName,
        balance: formData.balance || 0,
        transfer1: formData.transfer1 || 0,
        transfer2: formData.transfer2 || 0,
        transfer3: formData.transfer3 || 0,
        ice_quantity: formData.ice_quantity || 0,
        ice: formData.ice || 0,
        fuel: formData.fuel || 0,
        mileage: formData.mileage || 0,
        food: formData.food || 0,
        other_ops: formData.other_ops || 0,
        purchasing_kg: formData.purchasing_kg || 0,
        purchasing_center: formData.purchasing_center || 0,
        other_purchasing: formData.other_purchasing || 0,
        capital: formData.capital || 0,
        spending: calculatedSpending,
        remainder: calculatedRemainder,
        receipts: receipts.map((r) => ({
          id: r.id,
          type: r.type,
          category: r.category,
          amount: r.amount,
          fileUrl: r.fileUrl,
        })),
        created_by: user?.id || null,
      });

      setIsDialogOpen(false);
      setReceipts([]);
      toast.success('Expense record added successfully.');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save record.');
    }
  };

  const handleDeleteRecord = async (id: string) => {
    if (!confirm('Delete this expense record?')) return;
    try {
      await deleteExpense.mutateAsync(id);
      toast.success('Expense record deleted.');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to delete record.');
    }
  };

  const exportFileSuffix =
    selectedCenterFilter === 'all'
      ? 'Center_Expenses_All'
      : `Center_Expenses_${selectedCenterLabel.replace(/[^a-zA-Z0-9]+/g, '_')}`;

  if (isLoading) {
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
            Manage field office income, operations, purchasing, and budget center-by-center.
          </p>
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
                  <SelectItem value="all">All Centers ({centerCounts.all || 0})</SelectItem>
                  {sortedLocations.map((loc) => (
                    <SelectItem key={loc.id} value={loc.id}>
                      {loc.name} ({centerCounts[loc.id] || 0})
                    </SelectItem>
                  ))}
                  {(centerCounts.unassigned || 0) > 0 && (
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
          {sortedLocations.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40">
              <span className="text-xs font-semibold text-muted-foreground mr-1">Center Sheets:</span>
              <Button
                type="button"
                size="sm"
                variant={selectedCenterFilter === 'all' ? 'default' : 'outline'}
                className="h-7 text-xs rounded-full"
                onClick={() => setSelectedCenterFilter('all')}
              >
                All Centers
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
              <CardTitle>
                Daily Expense Sheet {selectedCenterFilter !== 'all' ? `— ${selectedCenterLabel}` : ''}
              </CardTitle>
              <CardDescription>
                Comprehensive view of center budgets and expenditures ({filteredRecords.length} entries).
              </CardDescription>
            </div>
            {selectedCenterFilter !== 'all' && (
              <Badge className="bg-primary/15 text-primary border-primary/30 gap-1.5 px-3 py-1">
                <MapPin className="h-3.5 w-3.5" />
                {selectedCenterLabel}
              </Badge>
            )}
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
                <TableHead colSpan={5} className="border-r text-center font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400">
                  Center Operations
                </TableHead>
                <TableHead colSpan={3} className="border-r text-center font-bold bg-rose-500/10 text-rose-700 dark:text-rose-400">
                  Purchasing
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
                <TableHead className="font-semibold bg-amber-500/5">Fuel</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">DAF 1779</TableHead>
                <TableHead className="font-semibold bg-amber-500/5">Food</TableHead>
                <TableHead className="border-r font-semibold bg-amber-500/5">Other</TableHead>
                {/* Purchasing */}
                <TableHead className="font-semibold bg-rose-500/5">KG</TableHead>
                <TableHead className="font-semibold bg-rose-500/5">Center</TableHead>
                <TableHead className="border-r font-semibold bg-rose-500/5">Other</TableHead>
                {/* Budget */}
                <TableHead className="font-semibold bg-emerald-500/5">Capital</TableHead>
                <TableHead className="font-semibold bg-emerald-500/5 text-destructive">Spending</TableHead>
                <TableHead className="font-bold bg-emerald-500/5">Remainder</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRecords.map((record) => (
                <TableRow key={record.id} className="hover:bg-muted/50 transition-colors">
                  <TableCell className="border-r font-medium">{record.entry_date}</TableCell>
                  {selectedCenterFilter === 'all' && (
                    <TableCell className="border-r">
                      <Badge variant="outline" className="font-medium gap-1">
                        <MapPin className="h-3 w-3 text-primary" />
                        {record.location_name || 'General'}
                      </Badge>
                    </TableCell>
                  )}
                  <TableCell className="border-r text-right">{Number(record.balance).toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-blue-500/5">{Number(record.transfer1).toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-blue-500/5">{Number(record.transfer2).toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right bg-blue-500/5">{Number(record.transfer3).toLocaleString()}</TableCell>
                  <TableCell className="border-r text-center font-bold bg-rose-500/5">{record.ice_quantity}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{Number(record.ice).toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{Number(record.fuel).toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{Number(record.mileage).toLocaleString()}</TableCell>
                  <TableCell className="text-right bg-amber-500/5">{Number(record.food).toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right bg-amber-500/5">{Number(record.other_ops).toLocaleString()}</TableCell>
                  <TableCell className="text-center font-bold bg-rose-500/5">{record.purchasing_kg}</TableCell>
                  <TableCell className="text-right bg-rose-500/5">{Number(record.purchasing_center).toLocaleString()}</TableCell>
                  <TableCell className="border-r text-right bg-rose-500/5">{Number(record.other_purchasing).toLocaleString()}</TableCell>
                  <TableCell className="text-right font-semibold bg-emerald-500/5">{Number(record.capital).toLocaleString()}</TableCell>
                  <TableCell className="text-right font-bold text-destructive bg-emerald-500/5">{Number(record.spending).toLocaleString()}</TableCell>
                  <TableCell className="text-right font-bold text-emerald-600 bg-emerald-500/5">{Number(record.remainder).toLocaleString()}</TableCell>
                  <TableCell className="border-l text-center">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive"
                      onClick={() => handleDeleteRecord(record.id)}
                      title="Delete Entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {filteredRecords.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={selectedCenterFilter === 'all' ? 19 : 18}
                    className="h-24 text-center text-muted-foreground"
                  >
                    No expense entries recorded {selectedCenterFilter !== 'all' ? `for ${selectedCenterLabel} ` : ''}yet. Click "New Entry" to add one.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Submitted Bills & Receipts Viewer */}
      <Card className="border-none shadow-elevated bg-card/65 backdrop-blur-sm">
        <CardHeader className="bg-muted/10 border-b border-border/40">
          <CardTitle>Submitted Bills & Receipts</CardTitle>
          <CardDescription>
            View all uploaded bills and receipts attached to expense records
            {selectedCenterFilter !== 'all' ? ` (${selectedCenterLabel})` : ''}.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {filteredRecords.flatMap((record) =>
              (record.receipts || []).map((receipt) => (
                <Card key={receipt.id} className="overflow-hidden shadow-sm border-border/50 hover:shadow-md transition-shadow">
                  <div className="aspect-[4/3] bg-muted/30 relative group">
                    {receipt.fileUrl ? (
                      <a href={receipt.fileUrl} target="_blank" rel="noreferrer" className="block w-full h-full">
                        <img
                          src={receipt.fileUrl}
                          alt={receipt.category}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      </a>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground">
                        <FileSpreadsheet className="h-10 w-10 mb-2 opacity-20" />
                        <span className="text-sm font-medium">No Image</span>
                      </div>
                    )}
                    <div className="absolute top-2 right-2 flex gap-2">
                      <Badge className={receipt.type === 'Bill' ? 'bg-primary' : 'bg-accent'}>
                        {receipt.type}
                      </Badge>
                    </div>
                  </div>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-bold text-foreground">{receipt.category}</p>
                        <p className="text-xs text-muted-foreground">Date: {record.entry_date}</p>
                        <p className="text-[11px] text-primary font-medium">{record.location_name || 'General'}</p>
                      </div>
                      <p className="font-bold text-primary">LKR {Number(receipt.amount).toLocaleString()}</p>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
            {filteredRecords.every((r) => !r.receipts || r.receipts.length === 0) && (
              <div className="col-span-full py-12 flex flex-col items-center justify-center text-muted-foreground bg-muted/5 rounded-xl border border-dashed border-border/50">
                <Inbox className="h-12 w-12 mb-3 opacity-20" />
                <p className="font-medium">No bills or receipts submitted yet.</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto p-0 border-none shadow-2xl rounded-2xl">
          <div className="bg-primary p-6 text-primary-foreground">
            <DialogTitle className="text-2xl font-display font-bold">Add Expense Record</DialogTitle>
            <DialogDescription className="text-primary-foreground/80 mt-1">
              Enter the daily values for center income, operations, and purchasing.
            </DialogDescription>
          </div>

          <div className="p-6 space-y-8">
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
                    <SelectItem value="none">General / Unassigned</SelectItem>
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

            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {/* Income */}
              <div className="border rounded-xl p-4 bg-blue-500/5 border-blue-500/20 space-y-4">
                <h4 className="font-bold text-blue-700 dark:text-blue-400 border-b border-blue-500/20 pb-2">Center Income</h4>
                <div className="space-y-2"><Label>Transfer 1</Label><Input type="number" value={formData.transfer1} onChange={(e) => handleInputChange('transfer1', e.target.value)} /></div>
                <div className="space-y-2"><Label>Transfer 2</Label><Input type="number" value={formData.transfer2} onChange={(e) => handleInputChange('transfer2', e.target.value)} /></div>
                <div className="space-y-2"><Label>Transfer 3</Label><Input type="number" value={formData.transfer3} onChange={(e) => handleInputChange('transfer3', e.target.value)} /></div>
              </div>

              {/* Operations */}
              <div className="border rounded-xl p-4 bg-amber-500/5 border-amber-500/20 space-y-4">
                <h4 className="font-bold text-amber-700 dark:text-amber-400 border-b border-amber-500/20 pb-2">Operations</h4>
                <div className="space-y-2"><Label>Ice Qty</Label><Input type="number" value={formData.ice_quantity} onChange={(e) => handleInputChange('ice_quantity', e.target.value)} /></div>
                <div className="space-y-2"><Label>Ice Exp</Label><Input type="number" value={formData.ice} onChange={(e) => handleInputChange('ice', e.target.value)} /></div>
                <div className="space-y-2"><Label>Fuel</Label><Input type="number" value={formData.fuel} onChange={(e) => handleInputChange('fuel', e.target.value)} /></div>
                <div className="space-y-2"><Label>DAF 1779</Label><Input type="number" value={formData.mileage} onChange={(e) => handleInputChange('mileage', e.target.value)} /></div>
                <div className="space-y-2"><Label>Food</Label><Input type="number" value={formData.food} onChange={(e) => handleInputChange('food', e.target.value)} /></div>
                <div className="space-y-2"><Label>Other</Label><Input type="number" value={formData.other_ops} onChange={(e) => handleInputChange('other_ops', e.target.value)} /></div>
              </div>

              {/* Purchasing */}
              <div className="border rounded-xl p-4 bg-rose-500/5 border-rose-500/20 space-y-4">
                <h4 className="font-bold text-rose-700 dark:text-rose-400 border-b border-rose-500/20 pb-2">Purchasing</h4>
                <div className="space-y-2"><Label>Purchasing KG</Label><Input type="number" value={formData.purchasing_kg} onChange={(e) => handleInputChange('purchasing_kg', e.target.value)} /></div>
                <div className="space-y-2"><Label>Center</Label><Input type="number" value={formData.purchasing_center} onChange={(e) => handleInputChange('purchasing_center', e.target.value)} /></div>
                <div className="space-y-2"><Label>Other</Label><Input type="number" value={formData.other_purchasing} onChange={(e) => handleInputChange('other_purchasing', e.target.value)} /></div>
              </div>

              {/* Budget & Totals */}
              <div className="border rounded-xl p-4 bg-emerald-500/5 border-emerald-500/20 space-y-4">
                <h4 className="font-bold text-emerald-700 dark:text-emerald-400 border-b border-emerald-500/20 pb-2">Center Budget</h4>
                <div className="space-y-2"><Label>Capital</Label><Input type="number" value={formData.capital} onChange={(e) => handleInputChange('capital', e.target.value)} /></div>

                <div className="mt-8 p-4 bg-background border rounded-xl space-y-3 shadow-inner">
                  <div className="flex justify-between items-center text-sm">
                    <span className="font-bold text-muted-foreground">Spending</span>
                    <span className="font-mono text-destructive font-bold">{calculatedSpending.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t pt-2">
                    <span className="font-bold text-muted-foreground">Remainder</span>
                    <span className="font-mono text-emerald-600 font-bold text-lg">{calculatedRemainder.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Expense Bills & Receipts */}
              <div className="md:col-span-4 border rounded-xl p-4 bg-slate-50/50 border-slate-200 dark:bg-slate-900/50 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="font-bold text-slate-700 dark:text-slate-300">Expense Bills & Receipts</h4>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddReceipt} className="h-8 text-xs font-bold border-2">
                    <Plus className="h-3 w-3 mr-1" /> Add Bill
                  </Button>
                </div>

                {receipts.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground bg-background rounded-lg border-2 border-dashed">
                    <Camera className="h-8 w-8 mx-auto mb-2 opacity-20" />
                    <p className="text-sm font-medium">No bills added yet</p>
                    <p className="text-xs">Add receipts for Ice, Food, Rent, Electricity, Service Bills etc.</p>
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
            <Button onClick={handleSave} disabled={createExpense.isPending} className="gradient-water text-white font-bold px-8">
              {createExpense.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save Record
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
