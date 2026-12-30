import { beforeEach, describe, expect, it, vi } from 'vitest'

const data = vi.hoisted(() => ({
  getAllPublishedSlugs: vi.fn(),
  getCategories: vi.fn(),
  getAuthors: vi.fn(),
}))
vi.mock('@/lib/data', () => data)

import sitemap, { dynamic } from '@/app/sitemap'

const COUNT = 200
const updatedAt = '2026-12-30T00:00:00.000Z'

beforeEach(() => {
  vi.clearAllMocks()
  // Bài id 1 chỉ có tiếng Việt, các bài còn lại có đủ hai ngôn ngữ.
  data.getAllPublishedSlugs.mockImplementation(async (locale: string) =>
    Array.from({ length: COUNT }, (_, i) => ({ id: i + 1, slug: `${locale}-bai-${i + 1}`, updatedAt })).filter((x) => locale === 'vi' || x.id !== 1),
  )
  data.getCategories.mockImplementation(async (locale: string) => [
    { id: 1, slug: `${locale}-seeding`, count: 3 },
    { id: 2, slug: `${locale}-trong`, count: 0 },
  ])
  data.getAuthors.mockResolvedValue([{ slug: 'realusers' }])
})

describe('sitemap', () => {
  it('không dựng sẵn lúc build, bài mới có mặt ngay', () => {
    expect(dynamic).toBe('force-dynamic')
  })

  it('có đủ mọi bài, số lượt hỏi DB không tăng theo số bài', async () => {
    const urls = (await sitemap()).map((x) => x.url)
    expect(urls.filter((u) => u.includes('/blog/vi-bai-'))).toHaveLength(COUNT)
    expect(urls.filter((u) => u.includes('/en/blog/en-bai-'))).toHaveLength(COUNT - 1)
    for (const fn of Object.values(data)) expect(fn).toHaveBeenCalledTimes(2)
  })

  it('bài đã dịch trỏ chéo hai ngôn ngữ, bài chưa dịch thì không khai hreflang', async () => {
    const entries = await sitemap()
    const langs = (part: string) => entries.find((x) => x.url.endsWith(part))?.alternates?.languages
    expect(langs('/blog/vi-bai-2/')).toEqual(langs('/en/blog/en-bai-2/'))
    expect(langs('/blog/vi-bai-2/')).toMatchObject({
      vi: expect.stringMatching(/\/blog\/vi-bai-2\/$/),
      en: expect.stringMatching(/\/en\/blog\/en-bai-2\/$/),
      'x-default': expect.stringMatching(/\/blog\/vi-bai-2\/$/),
    })
    expect(langs('/blog/vi-bai-1/')).toBeUndefined()
  })

  it('chuyên mục trống không vào sitemap', async () => {
    const urls = (await sitemap()).map((x) => x.url)
    expect(urls.some((u) => u.includes('vi-seeding'))).toBe(true)
    expect(urls.some((u) => u.includes('trong'))).toBe(false)
  })
})
