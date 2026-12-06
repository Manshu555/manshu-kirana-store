import {
  Boxes,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  IndianRupee,
  LayoutDashboard,
  Package,
  PackageCheck,
  Route,
  Settings,
  Tags,
  TicketPercent,
  Users,
} from 'lucide-react';

/**
 * Admin sidebar sections, in the order of the Phase 6 brief. `step` is the Phase 6 section that builds the
 * page; sections without a page yet show an honest "being built" screen (no mock data).
 */
export const ADMIN_SECTIONS = Object.freeze([
  { key: 'overview', path: '/admin', icon: LayoutDashboard, step: '6.1', end: true },
  { key: 'products', path: '/admin/products', icon: Package, step: '6.2' },
  { key: 'categories', path: '/admin/categories', icon: Tags, step: '6.3' },
  { key: 'inventory', path: '/admin/inventory', icon: Boxes, step: '6.4' },
  { key: 'orders', path: '/admin/orders', icon: ClipboardList, step: '6.5' },
  { key: 'packing', path: '/admin/packing', icon: PackageCheck, step: '6.6' },
  { key: 'routes', path: '/admin/routes', icon: Route, step: 'routes' },
  { key: 'cashCollection', path: '/admin/cash-collections', icon: IndianRupee, step: 'cash' },
  { key: 'customers', path: '/admin/customers', icon: Users, step: '6.7' },
  { key: 'wholesale', path: '/admin/wholesale', icon: Building2, step: '6.7b' },
  { key: 'coupons', path: '/admin/coupons', icon: TicketPercent, step: '6.8' },
  { key: 'settings', path: '/admin/settings', icon: Settings, step: '6.9' },
  { key: 'importExport', path: '/admin/import-export', icon: FileSpreadsheet, step: '6.10' },
]);
