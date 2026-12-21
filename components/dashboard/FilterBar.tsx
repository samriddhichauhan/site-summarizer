"use client";

import React from "react";
import { inputClass } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import type { Collection } from "@/types/collection";

interface FilterBarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  isSemantic: boolean;
  onToggleSemantic: () => void;
  selectedCollectionId: number | null;
  onCollectionChange: (id: number | null) => void;
  collections: Collection[];
  onlyFavorites: boolean;
  onToggleFavorites: () => void;
  sortBy: string;
  onSortChange: (sort: string) => void;
}

export function FilterBar({
  searchTerm,
  onSearchChange,
  isSemantic,
  onToggleSemantic,
  selectedCollectionId,
  onCollectionChange,
  collections,
  onlyFavorites,
  onToggleFavorites,
  sortBy,
  onSortChange,
}: FilterBarProps) {
  const select = "h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-canvas px-2 text-[13px] text-ink";
  const check = "flex cursor-pointer items-center gap-2 text-[13px] text-ink-muted";
  return (
    <div className="space-y-2.5 border-b border-line p-3">
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-faint" />
        <input
          type="search"
          aria-label="Search articles"
          placeholder="Search title, text or tag"
          value={searchTerm}
          maxLength={500}
          onChange={(e) => onSearchChange(e.target.value)}
          className={`${inputClass} pl-9!`}
        />
      </div>
      <div className="flex gap-2">
        {collections.length > 0 && (
          <select
            aria-label="Folder"
            value={selectedCollectionId ?? ""}
            onChange={(e) => onCollectionChange(e.target.value ? Number(e.target.value) : null)}
            className={select}
          >
            <option value="">All folders</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Sort by" value={sortBy} onChange={(e) => onSortChange(e.target.value)} className={select}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="title">Title A to Z</option>
          <option value="readingTime">Reading time</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className={check}>
          <input type="checkbox" checked={onlyFavorites} onChange={onToggleFavorites} className="h-4 w-4 accent-accent" />
          Favorites only
        </label>
        <label className={check} title="Also finds articles that use other words for the same topic">
          <input type="checkbox" checked={isSemantic} onChange={onToggleSemantic} className="h-4 w-4 accent-accent" />
          Search by meaning
        </label>
      </div>
    </div>
  );
}
