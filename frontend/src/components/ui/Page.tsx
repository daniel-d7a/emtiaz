import type { ReactNode } from 'react';

export function Page({ title, right, children, wide = false }: { title: string; right?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto w-full px-3 py-4 sm:px-5 ${wide ? 'max-w-[1440px]' : 'max-w-6xl'}`}>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        {right}
      </header>
      {children}
    </div>
  );
}
