import { useEffect } from 'react';
import { Link } from 'react-router';
import { Hammer } from 'lucide-react';
import { EmptyState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';

/** Honest placeholder for screens scheduled in a later build phase. */
export default function ComingSoon({ title, phase }) {
  useEffect(() => {
    document.title = `${title} — Manshu Kirana Store`;
  }, [title]);
  return (
    <div className="container-page py-10">
      <EmptyState
        icon={Hammer}
        title={`${title} is being built`}
        message={`This screen is scheduled for build phase ${phase}. Your cart is saved on this device in the meantime.`}
        action={<Button as={Link} to="/">Continue shopping</Button>}
      />
    </div>
  );
}
