
export function NcdDashboard() {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-teal-700">
          AYODHYA DISTRICT · NON-COMMUNICABLE DISEASES
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-900">
          NCD Dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Screening, diagnosis, treatment and health infrastructure monitoring
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-bold text-slate-800">
          NCD Dashboard Setup
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          The six NCD datasets will be connected here.
        </p>
      </div>
    </div>
  );
}

export default NcdDashboard;
