import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface EmployeeOption {
  id: string;
  name: string;
  area: string; // çalışma alanı etiketi (Depo, Üretim, ...)
}

/**
 * Yazarak aranabilir çalışan seçici.
 * Liste, tablo kaydırma alanlarına takılmasın diye fixed konumlanır.
 */
export default function EmployeeSearchSelect({
  inputId,
  options,
  value,
  onChange,
  disabled,
}: {
  inputId: string;
  options: EmployeeOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  const selected = options.find((option) => option.id === value);

  const normalized = (text: string) => text.toLocaleLowerCase('tr-TR');
  const filtered = query.trim()
    ? options.filter((option) => normalized(option.name).includes(normalized(query.trim())))
    : options;

  const computeRect = () => {
    const r = inputRef.current?.getBoundingClientRect();
    if (r) setRect({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 220) });
  };

  const openList = (resetQuery: boolean) => {
    computeRect();
    if (resetQuery) setQuery('');
    setIsOpen(true);
  };

  const closeList = () => {
    setIsOpen(false);
    setQuery('');
  };

  const pick = (id: string) => {
    onChange(id);
    closeList();
    inputRef.current?.blur();
  };

  // Kaydırma/boyut değişiminde fixed listeyi input'a yeniden hizala.
  // (Kapatmak yerine hizalama: focus'un tetiklediği otomatik kaydırma
  // listeyi daha açılmadan kapatıyordu.)
  useEffect(() => {
    if (!isOpen) return;
    const update = () => computeRect();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [isOpen]);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={isOpen}
        aria-autocomplete="list"
        value={isOpen ? query : selected?.name || ''}
        placeholder={selected?.name || 'Çalışan ara...'}
        onFocus={() => openList(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          // resetQuery=false: yazılan harf silinmesin
          if (!isOpen) openList(false);
        }}
        onBlur={() => {
          // Seçenek tıklaması onMouseDown+preventDefault ile focus'u koruduğundan
          // buraya sadece gerçek "dışarı tıklama" düşer
          closeList();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault(); // form submit olmasın
            if (filtered.length > 0) pick(filtered[0].id);
          } else if (e.key === 'Escape') {
            closeList();
            inputRef.current?.blur();
          }
        }}
        className="field-cell"
        disabled={disabled}
        autoComplete="off"
      />
      {isOpen && rect && createPortal(
        <div
          className="fixed z-[100] max-h-52 overflow-y-auto rounded-xl border border-ink-200/70 bg-white p-1.5 shadow-lifted"
          style={{ top: rect.top, left: rect.left, width: rect.width }}
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-ink-500">Sonuç bulunamadı</div>
          ) : (
            filtered.map((option) => (
              <button
                key={option.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(option.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-brand-50 ${
                  option.id === value ? 'bg-brand-50 font-semibold text-brand-800' : 'text-ink-700'
                }`}
              >
                <span>{option.name}</span>
                <span className="text-xs text-ink-500 whitespace-nowrap">{option.area}</span>
              </button>
            ))
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
