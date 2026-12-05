import { Link } from 'react-router';
import { MapPinOff } from 'lucide-react';
import { EmptyState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';

export default function NotFound() {
  return (
    <div className="container-page py-10">
      <EmptyState
        icon={MapPinOff}
        title="Page not found"
        message="The page you’re looking for has moved or doesn’t exist."
        action={<Button as={Link} to="/">Go to home</Button>}
      />
    </div>
  );
}
