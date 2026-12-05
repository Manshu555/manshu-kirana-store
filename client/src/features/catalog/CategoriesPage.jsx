import { useSelector } from 'react-redux';
import { CategoryGrid } from '../../components/home/CategoryGrid.jsx';

export default function CategoriesPage() {
  const categories = useSelector((s) => s.catalog.categories);
  return (
    <div className="container-page py-4">
      <CategoryGrid categories={categories.items} loading={categories.status !== 'succeeded'} />
    </div>
  );
}
