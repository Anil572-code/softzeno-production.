import { BookOpenText,
  BarChart3,
  Beer,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileText,
  Home,
  LayoutGrid,
  ReceiptText,
  Settings,
  ShoppingCart,
  Table2,
  Utensils,
  Warehouse,
  WalletCards,
} from "lucide-react";
import type { NavigationIconKey } from "../../constants/navigation";
type Props = {
  iconKey: NavigationIconKey;
  size?: number;
};
export function NavIcon({ iconKey, size = 18 }: Props) {
  const icons: Record<NavigationIconKey, React.ReactNode> = {
    dashboard: <LayoutGrid size={size} />,
    pos: <ShoppingCart size={size} />,
    tables: <Table2 size={size} />,
    orders: <ClipboardList size={size} />,
    kitchen: <ChefHat size={size} />,
    bar: <Beer size={size} />,
    menu: <Utensils size={size} />,
    billing: <ReceiptText size={size} />,
    reports: <BarChart3 size={size} />,
    settings: <Settings size={size} />,
    inventory: <Warehouse size={size} />,
    ledger: <FileText size={size} />,
    payments: <CreditCard size={size} />,
  };
  return icons[iconKey] ?? <Home size={size} />;
}

