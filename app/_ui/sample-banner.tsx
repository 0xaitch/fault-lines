export function SampleBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="banner" role="status">
      <b>Sample data</b> Every organisation, app, address and amount is invented. Set ZERION_API_KEY on the server for live data.
    </div>
  );
}
