export function SampleBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="banner" role="status">
      Sample data: every organisation, app, address and amount here is invented. Set ZERION_API_KEY on the server to use live Zerion data.
    </div>
  );
}
