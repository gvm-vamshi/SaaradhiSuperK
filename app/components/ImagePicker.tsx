'use client';

import { useRef } from 'react';
import { ImagePlus, X } from 'lucide-react';

const MAX_MB = 5;

export function ImagePicker({
  files, onChange, max = 3, disabled,
}: { files: File[]; onChange: (f: File[]) => void; max?: number; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);

  function add(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    const valid = picked.filter(f => f.type.startsWith('image/') && f.size <= MAX_MB * 1024 * 1024);
    onChange([...files, ...valid].slice(0, max));
    if (inputRef.current) inputRef.current.value = '';
  }
  function remove(i: number) { onChange(files.filter((_, ix) => ix !== i)); }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {files.map((f, i) => (
        <div key={i} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={URL.createObjectURL(f)} alt="" className="w-14 h-14 object-cover rounded-lg border border-slate-200" />
          <button type="button" onClick={() => remove(i)}
            className="absolute -top-1.5 -right-1.5 bg-slate-800 text-white rounded-full p-0.5 leading-none">
            <X size={11} />
          </button>
        </div>
      ))}
      {files.length < max && (
        <button type="button" onClick={() => inputRef.current?.click()} disabled={disabled}
          className="w-14 h-14 rounded-lg border-2 border-dashed border-slate-300 text-slate-400 hover:border-red-400 hover:text-red-500 flex items-center justify-center disabled:opacity-50">
          <ImagePlus size={18} />
        </button>
      )}
      <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={add} />
    </div>
  );
}
