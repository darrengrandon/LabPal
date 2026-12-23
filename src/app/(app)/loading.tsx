import { Skeleton } from '@/components/ui';

export default function Loading() {
  return (
    <div className="page">
      <span className="skel" style={{ width: 160, height: 24 }} />
      <div className="panel panel-body">
        <Skeleton rows={6} />
      </div>
    </div>
  );
}
