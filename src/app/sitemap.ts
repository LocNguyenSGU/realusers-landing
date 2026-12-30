import type { MetadataRoute } from 'next'

import { DEFAULT_LOCALE, LOCALES, pathsFor, type Locale } from '@/i18n'
import { getAllPublishedSlugs, getAuthors, getCategories } from '@/lib/data'
import { languageAlternates } from '@/lib/seo'
import { absoluteUrl } from '@/lib/site'

const langs = (alts: Partial<Record<Locale, string>>) => {
  const l = languageAlternates(alts)
  return l ? { languages: l } : undefined
}

// Làm mới theo giờ bên cạnh việc làm mới theo sự kiện (hook revalidate). Trên production, bài đăng bằng lịch hẹn
// (cron) làm mới được các trang blog nhưng sitemap vẫn đứng yên từ lần deploy (gặp 29-30/11). Có hạn 10 phút
// thì dù cơ chế theo sự kiện hụt, sitemap cũng tự cập nhật.
export const revalidate = 600

/** Gom đường dẫn của cùng một bài/chuyên mục ở mọi ngôn ngữ theo id, để khai hreflang mà không phải hỏi DB lại. */
function alternatesById(perLocale: { locale: Locale; paths: { id: number; path: string }[] }[]) {
  const byId = new Map<number, Partial<Record<Locale, string>>>()
  for (const { locale, paths } of perLocale) {
    for (const { id, path } of paths) byId.set(id, { ...byId.get(id), [locale]: path })
  }
  return byId
}

// Đọc thẳng từ DB: bài mới đăng/sửa thì hook revalidate làm mới file này, lastmod là giờ sửa thật.
// Mỗi ngôn ngữ một dòng, kèm link sang bản dịch (hreflang) khi bài đã được dịch.
// Số câu hỏi DB không được tăng theo số bài: hỏi từng bài một từng làm build Vercel quá 60 giây và hỏng (22/12).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Landing có đủ mọi ngôn ngữ (file tĩnh public/landing*.html), nên luôn khai đủ và trỏ chéo nhau.
  const homeAlts = Object.fromEntries(LOCALES.map((l) => [l, pathsFor(l).home]))
  const out: MetadataRoute.Sitemap = LOCALES.map((l) => ({
    url: absoluteUrl(pathsFor(l).home),
    changeFrequency: 'weekly' as const,
    priority: l === DEFAULT_LOCALE ? 1 : 0.9,
    alternates: langs(homeAlts),
  }))
  const blogAlts = Object.fromEntries(LOCALES.map((l) => [l, pathsFor(l).blog]))

  const data = await Promise.all(
    LOCALES.map(async (locale) => {
      const [posts, categories, authors] = await Promise.all([getAllPublishedSlugs(locale), getCategories(locale), getAuthors(locale)])
      return { locale, posts, categories: categories.filter((c) => c.slug), authors }
    }),
  )
  const postAlts = alternatesById(
    data.map(({ locale, posts }) => ({ locale, paths: posts.map((x) => ({ id: x.id, path: pathsFor(locale).post(x.slug) })) })),
  )
  const categoryAlts = alternatesById(
    data.map(({ locale, categories }) => ({
      locale,
      paths: categories.map((c) => ({ id: c.id, path: pathsFor(locale).category(c.slug as string) })),
    })),
  )

  for (const { locale, posts, categories, authors } of data) {
    const p = pathsFor(locale)
    if (locale !== DEFAULT_LOCALE && posts.length === 0) continue
    const latest = posts.reduce<string | undefined>((max, x) => (!max || x.updatedAt > max ? x.updatedAt : max), undefined)
    out.push({ url: absoluteUrl(p.blog), lastModified: latest, changeFrequency: 'daily', priority: 0.8, alternates: langs(blogAlts) })
    for (const post of posts) {
      out.push({
        url: absoluteUrl(p.post(post.slug)),
        lastModified: post.updatedAt,
        changeFrequency: 'monthly',
        priority: 0.7,
        alternates: langs(postAlts.get(post.id) ?? {}),
      })
    }
    for (const c of categories.filter((c) => c.count > 0)) {
      out.push({
        url: absoluteUrl(p.category(c.slug as string)),
        changeFrequency: 'weekly',
        priority: 0.5,
        alternates: langs(categoryAlts.get(c.id) ?? {}),
      })
    }
    for (const a of authors) {
      // Slug tác giả giống nhau ở mọi ngôn ngữ, nên bản dịch luôn có.
      const authorAlts = Object.fromEntries(LOCALES.map((l) => [l, pathsFor(l).author(a.slug as string)]))
      out.push({ url: absoluteUrl(p.author(a.slug as string)), changeFrequency: 'monthly', priority: 0.3, alternates: langs(authorAlts) })
    }
  }
  return out
}
