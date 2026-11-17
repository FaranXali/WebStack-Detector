import 'dotenv/config'
import { pathToFileURL } from 'node:url'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client.ts'
import { FINGERPRINT_RULES } from '../src/fingerprint/catalogue/index.ts'
import { seedFingerprints } from './fingerprints.ts'

/**
 * Seed data is the global technology catalogue and its detection rules from
 * blueprint §6.
 *
 * It contains no scans, detections or demo data: a fabricated scan would be a
 * lie in a report. Every write here is an upsert, so the seed can be run
 * repeatedly against the same database without duplicating rows.
 */

interface SeedSubcategory {
  name: string
}

interface SeedCategory {
  name: string
  description: string
  subcategories: SeedSubcategory[]
}

interface SeedTechnology {
  slug: string
  name: string
  website: string
  description: string
  category: string
  subcategory: string | null
}

export const CATEGORIES: SeedCategory[] = [
  {
    name: 'Frontend',
    description: 'Client-side application frameworks and libraries.',
    subcategories: [
      { name: 'UI library' },
      { name: 'Framework' },
      { name: 'Meta-framework' },
      { name: 'Library' },
    ],
  },
  {
    name: 'CMS',
    description: 'Content management systems that generate the website.',
    subcategories: [],
  },
  {
    name: 'CSS',
    description: 'Styling frameworks and utility systems.',
    subcategories: [{ name: 'Framework' }],
  },
  {
    name: 'Backend',
    description: 'Server-side application frameworks.',
    subcategories: [{ name: 'Framework' }],
  },
  {
    name: 'Database',
    description: 'Persistent data stores.',
    subcategories: [{ name: 'Relational' }, { name: 'Document' }, { name: 'Key-value store' }],
  },
  {
    name: 'Backend services',
    description: 'Managed platforms that provide backend capabilities.',
    subcategories: [{ name: 'BaaS' }],
  },
  {
    name: 'Build tooling',
    description: 'Bundlers and build tools.',
    subcategories: [{ name: 'Bundler' }],
  },
  {
    name: 'Runtime',
    description: 'Execution environments for application code.',
    subcategories: [],
  },
  {
    name: 'Language',
    description: 'Programming languages.',
    subcategories: [],
  },
]

export const TECHNOLOGIES: SeedTechnology[] = [
  {
    slug: 'react',
    name: 'React',
    website: 'https://react.dev',
    description: 'A JavaScript library for building user interfaces.',
    category: 'Frontend',
    subcategory: 'UI library',
  },
  {
    slug: 'nextjs',
    name: 'Next.js',
    website: 'https://nextjs.org',
    description: 'React framework for server-rendered and static web applications.',
    category: 'Frontend',
    subcategory: 'Meta-framework',
  },
  {
    slug: 'vue',
    name: 'Vue',
    website: 'https://vuejs.org',
    description: 'Progressive JavaScript framework for building user interfaces.',
    category: 'Frontend',
    subcategory: 'Framework',
  },
  {
    slug: 'angular',
    name: 'Angular',
    website: 'https://angular.dev',
    description: 'TypeScript-based web application framework.',
    category: 'Frontend',
    subcategory: 'Framework',
  },
  {
    slug: 'svelte',
    name: 'Svelte',
    website: 'https://svelte.dev',
    description: 'Compiler-driven UI framework for building web applications.',
    category: 'Frontend',
    subcategory: 'Framework',
  },
  {
    slug: 'jquery',
    name: 'jQuery',
    website: 'https://jquery.com',
    description: 'JavaScript library for DOM manipulation and events.',
    category: 'Frontend',
    subcategory: 'Library',
  },
  {
    slug: 'wordpress',
    name: 'WordPress',
    website: 'https://wordpress.org',
    description: 'Open-source content management system.',
    category: 'CMS',
    subcategory: null,
  },
  {
    slug: 'bootstrap',
    name: 'Bootstrap',
    website: 'https://getbootstrap.com',
    description: 'CSS framework for responsive, mobile-first sites.',
    category: 'CSS',
    subcategory: 'Framework',
  },
  {
    slug: 'tailwind-css',
    name: 'Tailwind CSS',
    website: 'https://tailwindcss.com',
    description: 'Utility-first CSS framework.',
    category: 'CSS',
    subcategory: 'Framework',
  },
  {
    slug: 'express',
    name: 'Express',
    website: 'https://expressjs.com',
    description: 'Minimal Node.js web framework.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'nestjs',
    name: 'NestJS',
    website: 'https://nestjs.com',
    description: 'Progressive Node.js framework for server-side applications.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'django',
    name: 'Django',
    website: 'https://www.djangoproject.com',
    description: 'High-level Python web framework.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'flask',
    name: 'Flask',
    website: 'https://flask.palletsprojects.com',
    description: 'Lightweight Python web framework.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'laravel',
    name: 'Laravel',
    website: 'https://laravel.com',
    description: 'PHP web application framework.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'spring-boot',
    name: 'Spring Boot',
    website: 'https://spring.io/projects/spring-boot',
    description: 'Java framework for production-ready applications.',
    category: 'Backend',
    subcategory: 'Framework',
  },
  {
    slug: 'postgresql',
    name: 'PostgreSQL',
    website: 'https://www.postgresql.org',
    description: 'Open-source relational database.',
    category: 'Database',
    subcategory: 'Relational',
  },
  {
    slug: 'mysql',
    name: 'MySQL',
    website: 'https://www.mysql.com',
    description: 'Open-source relational database.',
    category: 'Database',
    subcategory: 'Relational',
  },
  {
    slug: 'mongodb',
    name: 'MongoDB',
    website: 'https://www.mongodb.com',
    description: 'Document-oriented NoSQL database.',
    category: 'Database',
    subcategory: 'Document',
  },
  {
    slug: 'redis',
    name: 'Redis',
    website: 'https://redis.io',
    description: 'In-memory key-value store used as a cache and message broker.',
    category: 'Database',
    subcategory: 'Key-value store',
  },
  {
    slug: 'firebase',
    name: 'Firebase',
    website: 'https://firebase.google.com',
    description: "Google's backend-as-a-service platform.",
    category: 'Backend services',
    subcategory: 'BaaS',
  },
  {
    slug: 'vite',
    name: 'Vite',
    website: 'https://vite.dev',
    description: 'Front-end build tool with a fast development server.',
    category: 'Build tooling',
    subcategory: 'Bundler',
  },
  {
    slug: 'webpack',
    name: 'Webpack',
    website: 'https://webpack.js.org',
    description: 'Module bundler for JavaScript applications.',
    category: 'Build tooling',
    subcategory: 'Bundler',
  },
  {
    slug: 'nodejs',
    name: 'Node.js',
    website: 'https://nodejs.org',
    description: 'JavaScript runtime built on V8.',
    category: 'Runtime',
    subcategory: null,
  },
  {
    slug: 'php',
    name: 'PHP',
    website: 'https://www.php.net',
    description: 'Server-side scripting language.',
    category: 'Language',
    subcategory: null,
  },
  {
    slug: 'python',
    name: 'Python',
    website: 'https://www.python.org',
    description: 'General-purpose programming language.',
    category: 'Language',
    subcategory: null,
  },
  {
    slug: 'java',
    name: 'Java',
    website: 'https://www.java.com',
    description: 'Object-oriented programming language and platform.',
    category: 'Language',
    subcategory: null,
  },
]

function required<T>(map: Map<string, T>, key: string, kind: string): T {
  const value = map.get(key)
  if (value === undefined) {
    throw new Error(`Seed data references an unknown ${kind}: ${key}`)
  }
  return value
}

/**
 * Idempotent: safe to run on every migration or repeatedly in tests. Existing
 * rows are updated so copy changes propagate without creating duplicates.
 */
export async function seed(prisma: PrismaClient): Promise<void> {
  const categoryIds = new Map<string, string>()
  const subcategoryIds = new Map<string, string>()
  const technologyIds = new Map<string, string>()

  for (const category of CATEGORIES) {
    const record = await prisma.category.upsert({
      where: { name: category.name },
      update: { description: category.description },
      create: { name: category.name, description: category.description },
    })
    categoryIds.set(category.name, record.id)

    for (const subcategory of category.subcategories) {
      const subRecord = await prisma.subcategory.upsert({
        where: {
          categoryId_name: { categoryId: record.id, name: subcategory.name },
        },
        update: {},
        create: { categoryId: record.id, name: subcategory.name },
      })
      subcategoryIds.set(`${category.name}/${subcategory.name}`, subRecord.id)
    }
  }

  for (const technology of TECHNOLOGIES) {
    const record = await prisma.technology.upsert({
      where: { slug: technology.slug },
      update: {
        name: technology.name,
        description: technology.description,
        website: technology.website,
      },
      create: {
        slug: technology.slug,
        name: technology.name,
        description: technology.description,
        website: technology.website,
      },
    })

    const categoryId = required(categoryIds, technology.category, 'category')
    const subcategoryId =
      technology.subcategory === null
        ? null
        : required(
            subcategoryIds,
            `${technology.category}/${technology.subcategory}`,
            'subcategory',
          )

    await prisma.technologyCategory.upsert({
      where: {
        technologyId_categoryId: { technologyId: record.id, categoryId },
      },
      update: { subcategoryId },
      create: { technologyId: record.id, categoryId, subcategoryId },
    })

    technologyIds.set(technology.slug, record.id)
  }

  await seedFingerprints(prisma, technologyIds)
}

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL']
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Run the seed from apps/api with `npm run db:seed`.')
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })

  try {
    await seed(prisma)
    console.log(
      `Seed complete: ${TECHNOLOGIES.length} technologies, ${CATEGORIES.length} categories, ` +
        `${FINGERPRINT_RULES.length} fingerprints.`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

const entryPoint = process.argv[1]

if (entryPoint !== undefined && import.meta.url === pathToFileURL(entryPoint).href) {
  void main().catch((error: unknown) => {
    console.error('Database seed failed:', error)
    process.exit(1)
  })
}
