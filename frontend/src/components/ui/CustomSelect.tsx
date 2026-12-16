import React, { useState, useEffect, useRef } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = "Select...",
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find(opt => opt.value === value);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between py-2.5 px-4 bg-slate-950/40 border border-white/6 hover:border-white/12 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-sm text-slate-200 focus:border-brand-primary outline-none cursor-pointer transition"
      >
        <span className={selectedOption ? "text-slate-200 font-medium" : "text-slate-500 font-medium"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown className={`text-slate-400 transition-transform duration-200 shrink-0 ml-2 ${isOpen ? 'rotate-180' : ''}`} size={16} />
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 z-[200] max-h-60 overflow-y-auto bg-slate-900/95 backdrop-blur-md border border-white/10 rounded-2xl shadow-xl shadow-black/80 p-1.5 animate-fadeIn">
          {options.map((opt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setIsOpen(false);
              }}
              className={`w-full text-left px-3.5 py-2 text-xs rounded-xl transition flex items-center justify-between ${
                opt.value === value
                  ? 'bg-brand-primary/10 text-brand-primary font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <span>{opt.label}</span>
              {opt.value === value && <Check size={12} className="text-brand-primary shrink-0" />}
            </button>
          ))}
          {options.length === 0 && (
            <div className="px-3.5 py-2 text-xs text-slate-500 font-medium italic">
              No options available
            </div>
          )}
        </div>
      )}
    </div>
  );
};
