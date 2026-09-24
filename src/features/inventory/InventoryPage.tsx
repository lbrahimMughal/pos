import { useState } from 'react'

import { useActiveLocation } from '../locations/useActiveLocation'
import { LOW_STOCK_THRESHOLD } from '../../lib/constants'
import {
  useAdjustStock,
  useCategories,
  useCreateItem,
  useCreateVariant,
  useInventoryItems,
  useItemVariants,
  useUpdateItem,
  type InventoryItem,
  type ItemFormValues,
  type ItemVariant,
  type StockAdjustmentValues,
} from './hooks'

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

export default function InventoryPage() {
  const { data: items, isLoading, error } = useInventoryItems()
  const { data: categories } = useCategories()
  const { activeLocation } = useActiveLocation()
  const createItem = useCreateItem()
  const updateItem = useUpdateItem()
  const adjustStock = useAdjustStock()

  const [modalMode, setModalMode] = useState<'add' | 'edit' | 'adjust' | null>(null)
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null)
  const [adjustingVariant, setAdjustingVariant] = useState<ItemVariant | null>(null)

  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  const openAdd = () => {
    setSelectedItem(null)
    setFormErrors({})
    setModalMode('add')
  }

  const openEdit = (item: InventoryItem) => {
    setSelectedItem(item)
    setFormErrors({})
    setModalMode('edit')
  }

  const openAdjust = (item: InventoryItem, variant?: ItemVariant) => {
    setSelectedItem(item)
    setAdjustingVariant(variant ?? null)
    setFormErrors({})
    setModalMode('adjust')
  }

  const closeModal = () => {
    setModalMode(null)
    setSelectedItem(null)
    setAdjustingVariant(null)
    setFormErrors({})
  }

  const validateItemForm = (values: ItemFormValues): Record<string, string> => {
    const errors: Record<string, string> = {}
    if (!values.name.trim()) errors.name = 'Name is required'
    if (values.price < 0) errors.price = 'Price cannot be negative'
    return errors
  }

  const handleItemSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const formData = new FormData(form)

    const values: ItemFormValues = {
      name: String(formData.get('name') ?? '').trim(),
      price: Number(formData.get('price') ?? 0),
      category_id: String(formData.get('category_id') ?? ''),
      barcode: String(formData.get('barcode') ?? '').trim(),
      track_stock: formData.get('track_stock') === 'on',
      is_active: formData.get('is_active') === 'on',
    }

    const errors = validateItemForm(values)
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    if (modalMode === 'edit' && selectedItem) {
      updateItem.mutate({ id: selectedItem.id, ...values }, { onSuccess: closeModal })
    } else {
      createItem.mutate(values, { onSuccess: closeModal })
    }
  }

  const handleAdjustSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!selectedItem) return

    const formData = new FormData(e.currentTarget)
    const rawQty = Number(formData.get('qty') ?? 0)
    const direction = String(formData.get('direction') ?? 'in')

    const errors: Record<string, string> = {}
    if (!Number.isFinite(rawQty) || rawQty <= 0) errors.qty = 'Enter a positive quantity'
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    const delta_qty = direction === 'out' ? -rawQty : rawQty
    const values: StockAdjustmentValues = {
      item_id: selectedItem.id,
      variant_id: adjustingVariant?.id,
      delta_qty,
      reason_type: 'adjustment',
    }

    adjustStock.mutate(values, { onSuccess: closeModal })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-gray-600">Loading inventory…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-red-600">Failed to load inventory: {error.message}</p>
      </div>
    )
  }

  return (
    <div className="bg-gray-50 p-6">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Inventory</h1>
            <p className="text-sm text-gray-500">{activeLocation?.name ?? 'Select a location'}</p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            data-testid="add-item-button"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
          >
            Add Item
          </button>
        </div>

        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-100 text-gray-700">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Stock</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items?.map((item) => {
                const lowStock = item.track_stock && item.stock < LOW_STOCK_THRESHOLD
                return (
                  <tr key={item.id} data-testid={`inventory-row-${item.id}`} className={lowStock ? 'bg-red-50' : undefined}>
                    <td className="px-4 py-3 font-medium text-gray-900" data-testid="item-name">{item.name}</td>
                    <td className="px-4 py-3 text-gray-600">{item.categories?.name ?? 'Uncategorized'}</td>
                    <td className="px-4 py-3 text-gray-900" data-testid="item-price">{formatCurrency(item.price)}</td>
                    <td className="px-4 py-3 text-gray-900" data-testid="item-stock">
                      {item.stock}
                      {item.totalStock !== item.stock && (
                        <span className="ml-2 text-xs text-gray-500">({item.totalStock} total)</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {lowStock ? (
                        <span data-testid="low-stock-badge" className="rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
                          Low Stock
                        </span>
                      ) : item.is_active ? (
                        <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700">
                          Active
                        </span>
                      ) : (
                        <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700">
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          data-testid="edit-button"
                          className="rounded-md border border-gray-300 px-3 py-1 text-xs hover:bg-gray-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openAdjust(item)}
                          data-testid="adjust-stock-button"
                          className="rounded-md border border-gray-300 px-3 py-1 text-xs hover:bg-gray-100"
                        >
                          Adjust Stock
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modalMode === 'add' || modalMode === 'edit' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">
              {modalMode === 'edit' ? 'Edit Item' : 'Add Item'}
            </h2>
            <form onSubmit={handleItemSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Name</label>
                <input
                  name="name"
                  type="text"
                  data-testid="item-name-input"
                  defaultValue={selectedItem?.name ?? ''}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                {formErrors.name && <p className="mt-1 text-xs text-red-600">{formErrors.name}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Price</label>
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  data-testid="item-price-input"
                  defaultValue={selectedItem?.price ?? 0}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                {formErrors.price && <p className="mt-1 text-xs text-red-600">{formErrors.price}</p>}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Barcode</label>
                <div className="mt-1 flex gap-2">
                  <input
                    name="barcode"
                    type="text"
                    data-testid="item-barcode-input"
                    data-barcode-target="true"
                    defaultValue={selectedItem?.barcode ?? ''}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    placeholder="Scan or type barcode"
                  />
                  <button
                    type="button"
                    data-testid="item-barcode-scan-button"
                    onClick={(e) => {
                      const input = e.currentTarget.previousElementSibling as HTMLInputElement | null
                      input?.focus()
                    }}
                    className="rounded-md border border-gray-300 px-3 py-2 text-sm hover:bg-gray-100"
                    title="Focus barcode field for scanner"
                  >
                    Scan
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Category</label>
                <select
                  name="category_id"
                  data-testid="item-category-select"
                  defaultValue={selectedItem?.category_id ?? ''}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Uncategorized</option>
                  {categories?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  name="track_stock"
                  type="checkbox"
                  data-testid="item-track-stock-checkbox"
                  defaultChecked={selectedItem?.track_stock ?? true}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label className="text-sm text-gray-700">Track stock</label>
              </div>

              {modalMode === 'edit' && (
                <div className="flex items-center gap-2">
                  <input
                    name="is_active"
                    type="checkbox"
                    data-testid="item-active-checkbox"
                    defaultChecked={selectedItem?.is_active ?? true}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  <label className="text-sm text-gray-700">Active</label>
                </div>
              )}

              {modalMode === 'edit' && selectedItem && (
                <VariantsSection
                  item={selectedItem}
                  onAdjust={(variant) => openAdjust(selectedItem, variant)}
                />
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="item-save-button"
                  disabled={createItem.isPending || updateItem.isPending}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50"
                >
                  {createItem.isPending || updateItem.isPending ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {modalMode === 'adjust' && selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-lg">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">Adjust Stock</h2>
            <p className="mb-4 text-sm text-gray-600">
              {selectedItem.name}
              {adjustingVariant && (
                <span className="block text-xs text-gray-500">
                  Variant: {formatVariantAttributes(adjustingVariant.variant_attributes)}
                </span>
              )}
            </p>
            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Direction</label>
                <select
                  name="direction"
                  data-testid="adjust-direction-select"
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="in">Stock In</option>
                  <option value="out">Stock Out</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Quantity</label>
                <input
                  name="qty"
                  type="number"
                  min="1"
                  step="1"
                  data-testid="adjust-qty-input"
                  defaultValue={1}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                {formErrors.qty && <p className="mt-1 text-xs text-red-600">{formErrors.qty}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="adjust-save-button"
                  disabled={adjustStock.isPending}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50"
                >
                  {adjustStock.isPending ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function formatVariantAttributes(attrs: Record<string, string>) {
  return Object.entries(attrs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ') || '—'
}

function VariantsSection(props: { item: InventoryItem; onAdjust: (variant: ItemVariant) => void }) {
  const variants = useItemVariants(props.item.id)
  const createVariant = useCreateVariant()

  const [attrs, setAttrs] = useState<{ key: string; value: string }[]>([{ key: '', value: '' }])
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [priceDelta, setPriceDelta] = useState('')

  const addAttr = () => setAttrs((prev) => [...prev, { key: '', value: '' }])
  const updateAttr = (index: number, patch: Partial<{ key: string; value: string }>) => {
    setAttrs((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)))
  }
  const removeAttr = (index: number) => setAttrs((prev) => prev.filter((_, i) => i !== index))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const variantAttributes: Record<string, string> = {}
    attrs.forEach((a) => {
      if (a.key.trim()) variantAttributes[a.key.trim()] = a.value.trim()
    })
    createVariant.mutate(
      {
        itemId: props.item.id,
        variant_attributes: variantAttributes,
        sku: sku || null,
        barcode: barcode || null,
        price_delta: Number.parseFloat(priceDelta) || 0,
      },
      {
        onSuccess: () => {
          setAttrs([{ key: '', value: '' }])
          setSku('')
          setBarcode('')
          setPriceDelta('')
        },
      },
    )
  }

  return (
    <div className="border-t border-gray-100 pt-4">
      <h3 className="mb-2 text-sm font-semibold text-gray-900">Variants</h3>

      {variants.data && variants.data.length > 0 ? (
        <table className="mb-3 w-full text-xs">
          <thead className="text-left text-gray-500">
            <tr>
              <th className="pb-1 font-medium">Attributes</th>
              <th className="pb-1 font-medium">SKU</th>
              <th className="pb-1 font-medium">Price delta</th>
              <th className="pb-1 font-medium">Stock</th>
              <th className="pb-1 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {variants.data.map((variant) => (
              <tr key={variant.id} className="border-b border-gray-50">
                <td className="py-1">{formatVariantAttributes(variant.variant_attributes)}</td>
                <td className="py-1 text-gray-600">{variant.sku ?? '—'}</td>
                <td className="py-1 text-gray-600">{formatCurrency(variant.price_delta)}</td>
                <td className="py-1 text-gray-600">{variant.stock}</td>
                <td className="py-1 text-right">
                  <button
                    type="button"
                    onClick={() => props.onAdjust(variant)}
                    className="text-blue-600 hover:underline"
                  >
                    Adjust
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mb-3 text-xs text-gray-500">No variants yet.</p>
      )}

      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="space-y-2">
          {attrs.map((a, i) => (
            <div key={i} className="flex gap-2">
              <input
                type="text"
                placeholder="Attribute"
                value={a.key}
                onChange={(e) => updateAttr(i, { key: e.target.value })}
                className="flex-1 rounded-md border border-gray-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                placeholder="Value"
                value={a.value}
                onChange={(e) => updateAttr(i, { value: e.target.value })}
                className="flex-1 rounded-md border border-gray-300 px-2 py-1 text-xs"
              />
              {attrs.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeAttr(i)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={addAttr}
            className="text-xs text-blue-600 hover:underline"
          >
            + Add attribute
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            placeholder="SKU"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="rounded-md border border-gray-300 px-2 py-1 text-xs"
          />
          <input
            type="text"
            placeholder="Barcode"
            data-barcode-target="true"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            className="rounded-md border border-gray-300 px-2 py-1 text-xs"
          />
          <input
            type="number"
            placeholder="Price delta"
            step="0.01"
            value={priceDelta}
            onChange={(e) => setPriceDelta(e.target.value)}
            className="rounded-md border border-gray-300 px-2 py-1 text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={createVariant.isPending || attrs.every((a) => !a.key.trim())}
          className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {createVariant.isPending ? 'Adding…' : 'Add Variant'}
        </button>
      </form>
    </div>
  )
}
