/* The playbooks Traction works by, as they ship.

   Each one is a skill: what good work of that kind looks like, written down once and read by
   the AI every time it does that kind of job. They began as the playbooks of the agent team in
   the separate agent app; here they belong to Traction, so the work is done the same way
   whether that app is running or not.

   This file holds the originals and which work uses which. What an owner has changed lives in
   the database (skills.ts), so "Back to the original" always has something to go back to.
   Nothing is imported here, so the choosing can be tested on its own. */

export type SkillGroup = "Brand" | "Planning" | "Writing" | "Pictures" | "Talking to people" | "On request";
export const SKILL_GROUPS: SkillGroup[] = ["Brand", "Planning", "Writing", "Pictures", "Talking to people", "On request"];
/* The kinds of work that read skills: the queue's jobs, plus the ones that are not queued. */
export type SkillUse = "onboard" | "brand" | "ideas" | "topics" | "research" | "slides" | "postercopy" | "copy" | "image" | "ask" | "replies" | "conversations" | "watch" | "blog";
export const USE_LABEL: Record<SkillUse, string> = {
  onboard: "Studying a new brand", brand: "Brand profile", ideas: "Post ideas for the month", topics: "Topic choices",
  research: "Research for a post", slides: "Carousel slides", postercopy: "Poster wording", copy: "Captions",
  image: "Posters and pictures", ask: "Questions on Home", replies: "Replies to comments", conversations: "The Engager",
  watch: "Keeping up with the market", blog: "Blog articles",
};

/* home: written for BNC alone (its products, its look). Another brand never gets its text;
   `other` is what that brand starts from instead, and without one the skill is not shown there.
   words: on request, the words in a Home question that call for it. */
export type Skill = { key: string; name: string; what: string; group: SkillGroup; uses: SkillUse[]; body: string; home?: boolean; other?: string; words?: RegExp };

export const SKILLS: Skill[] = [
  {
    key: "house-rules", name: "House rules", what: "The facts, the voice and the words never to use. Read before any writing.",
    group: "Brand", uses: ["ideas", "topics", "research", "slides", "postercopy", "copy", "replies", "conversations", "blog"], home: true,
    body: `The brand
- BNC Motors. "Electric motorcycles built in India". bncmotors.in
- Electric two-wheelers made in Coimbatore. The Challenger (S110, S125) is a utility vehicle for commuting, carrying loads and rough roads. Etrol is its battery technology.
- Who it is for: urban commuters aged 22 to 40, fleet buyers, dealers.
- What buyers care about: usable range on a commute, nearby service and parts, comfort on broken roads and with a pillion, where to charge, load and storage, what it costs to buy and own.

Approved product facts
- The Challenger comes as the S110 and S125.
- It has a double-cradle, high-tensile steel, exoskeletal frame.
- It carries loads of 200+ kg. Do not call it the only two-wheeler at 200 kg.
- The electronics are designed, developed and built in-house.
- The Etrol portable charger works from a standard 6A socket.
- The Etrol battery is IP67 rated and meets AIS-156 Amendment 3 Phase 2.

Facts
1. State only facts that are in the job, above, or in a source you read and can link.
2. Never state a price, range, top speed, battery size, warranty length, subsidy or EMI amount unless the job gives it as approved. Write [check spec sheet] in its place.
3. Never name or compare against a competitor in anything that will be published. Competitors belong in research only.
4. Battery swapping, UPS use and home renewable support are future plans. Never write them as available today.
5. Treat a fact older than 120 days as stale: check it again or leave it out.

Voice
- Confident, precise, no hype. Short sentences. Talk range, build quality and ownership cost, not buzzwords.
- No exclamation marks. No emoji in the first line.
- Published captions are in English. Replies match the commenter's language, including Hindi or Tamil mixed with English.
- Never use: thrilled, kindly, do the needful, leverage, framework, ecosystem, strategic, holistic, robust.`,
    other: `Facts
1. State only facts that are in the job or in a source you read and can link.
2. Never invent a product number, price, offer, award or testimonial. Write [check] where one is needed.
3. Never name or compare against a competitor in anything that will be published. Competitors belong in research only.
4. Treat a fact older than 120 days as stale: check it again or leave it out.

Voice
- Follow the brand's own tone as given in the job. Plain words, short sentences, no hype.
- No exclamation marks. No emoji in the first line.
- Never use: thrilled, kindly, do the needful, leverage, holistic, robust.`,
  },
  {
    key: "content-strategy", name: "Planning what to post", what: "How topics are chosen, balanced across the week and tied to something real.",
    group: "Planning", uses: ["onboard", "brand", "ideas", "topics"],
    body: `- Work in this order: what is happening in the world, who we are talking to, what they are already talking about, the idea, then the post.
- Every idea needs a real signal behind it: a search people type, a headline, a thread, a key date from two days before to three days after the post. Name the signal. If there is none, pick another idea.
- Serve one kind of reader at one moment: someone who does not know us yet (teach), someone comparing (show proof), someone ready to buy (make the next step easy), an owner (help them get more from it). Do not aim one post at all four.
- Across a week, keep roughly this balance: 40% useful or teaching, 25% proof such as owners and behind the scenes, 20% conversation such as questions and opinions, 15% direct offer. Never two hard-sell posts in a row.
- The options for one post must be different ideas, not one idea reworded.
- Prefer specific over broad: "charging from a 6A socket at home" beats "EV charging".
- One strong piece can become several: note when a topic would also make a carousel, a short video or a blog.
- When past results are in the job, use them. Do not call anything a pattern unless at least three posts on each side support it.`,
  },
  {
    key: "market-research", name: "Market research", what: "Where to look, what to trust and how to separate a finding from an opinion.",
    group: "Planning", uses: ["onboard", "brand", "research", "watch"],
    body: `- Start from the question. What decision does this help? Research that changes no decision is left out.
- Trust sources in this order: the company's own data, then primary sources (a ministry page, a company announcement, a filing, a price page), then established news and industry bodies, then reviews and forums. Forums are good for how people phrase things and weak for numbers.
- Every fact carries its source and date. If you could not check it, say "unverified".
- Never invent statistics, market sizes, quotes or competitor prices. Say what you could not find.
- Keep the finding (what the source says) apart from the reading of it (what it means for us).
- Quote how people actually phrase a problem. Do not tidy it into marketing language.
- On competitors: what they say, to whom, with what proof. Then name where they all say the same thing, and the gap we can own. If a competitor has done nothing worth noting, say so.
- Offer angles that follow from what you found, each with one line a reader would remember.`,
  },
  {
    key: "keep-learning", name: "Keeping up with the market", what: "What the morning watch looks for and what is worth keeping.",
    group: "Planning", uses: ["watch"],
    body: `- Look for what has changed, not for background: policy and subsidies, safety rules, charging, battery supply and prices, category sales, competitor launches and price changes, what riders ask and complain about.
- One fact per finding, with the page you actually read. A finding with no link is thrown away.
- If it is already known, leave it out unless it has moved. If it moved, say what changed.
- High confidence means a primary source or two independent ones. Otherwise medium. A single forum post is low.
- For each finding say in one line why it matters to this company. If you cannot, it is not a finding.`,
  },
  {
    key: "copywriting", name: "Copywriting", what: "How words are built to be read: hook, proof, one thing to do.",
    group: "Writing", uses: ["slides", "postercopy", "copy", "blog"],
    body: `Before writing, settle four things: who is reading, what they want, what stops them, and the one thing we want them to do.

Shapes that work
- Attention, interest, desire, action: the default for a short post.
- Problem, what it costs to leave it, the answer: when the reader already feels the problem.
- Before, after, how to get there: for stories.
- Feature, so that, so you: to turn a specification into a reason.

Rules
- Benefit before feature. "You" more than "we".
- One idea a sentence. Short words. Active voice.
- Be specific. Clear beats clever.
- One call to action, written as a verb: "Book a test ride".
- Proof beside every big claim. If the proof is missing, mark it [check] and move on.
- When asked for options, change the angle (gain, pain, proof), not just the wording.`,
  },
  {
    key: "social-media", name: "Social media", what: "What each platform rewards, and what every post must have.",
    group: "Writing", uses: ["ideas", "topics", "copy"],
    body: `Every post has a first line that stops the scroll, one point worth reading, and one thing to do next.

- Instagram: the first line is the hook. Carousels and short videos travel furthest. One idea a slide, and the last slide asks for something.
- LinkedIn: the first two lines decide everything, because the rest is folded away. Short paragraphs, one clear point, no link in the body.
- Facebook: friendly and local. Questions do well.
- X: one sharp idea that stands by itself.
- Short video: the strongest moment in the first two seconds, not a greeting. One idea, words on screen.

First lines that work: a surprising true number; a question to one kind of person; "most people get this wrong"; "stop doing this if you want that". Never promise something the post does not deliver.`,
  },
  {
    key: "copy-style", name: "How BNC writes", what: "The shape of captions, picture text, carousels and blogs for BNC.",
    group: "Writing", uses: ["slides", "postercopy", "copy", "blog"], home: true,
    body: `Captions
- Three options must be three different posts: the practical benefit, a question or a rider's voice, and one short and punchy.
- Plain text. No links inside sentences. On LinkedIn, no walls of emoji.
- Hashtags are lowercase, without spaces, and specific rather than generic.

Words on the picture
- This is the line read in half a second while scrolling. It is not the caption.
- At most 7 words. A second line only if it adds something, at most 10.
- No hashtags, no emoji, no quotation marks, no full stop on a stamp.

Carousels
- Slide 1 stops the scroll, the middle slides carry one idea each, the last one asks for something.
- A picture idea is one sentence about the product, a detail, a rider or a simple diagram.

Blogs
- 500 to 800 words. Answer the question in the first paragraph. Mark every missing fact with [check].`,
  },
  {
    key: "final-check", name: "Check before handing over", what: "The last read every caption gets before a person sees it.",
    group: "Writing", uses: ["slides", "copy", "blog"],
    body: `Read your own work once more before you answer, and fix what fails:
- Does it say what the brief asked, to the reader the brief named?
- Is every number, claim and quote in the job or in a source? If not, take it out or mark it [check].
- Is there exactly one thing to do at the end?
- Are the brand and product names spelled correctly?
- Is it the right length for where it will run?
- Would a person who knows these products nod, or wince?`,
  },
  {
    key: "picture-making", name: "Making pictures", what: "What makes a picture look like a real photograph of the real product.",
    group: "Pictures", uses: ["image"],
    body: `- The product in the product photo must stay exactly itself: shape, proportions, colour, badges and details. Never invent a different one and never recolour it.
- One clear subject. Light and shadow agree with the setting. Nothing floats.
- Leave calm, empty space where a headline will go.
- No other company's logo, no recognisable real person, no watermark.
- If the layout picture shows somebody else's product, take the layout only.`,
  },
  {
    key: "image-style", name: "The BNC look", what: "Setting, light and colour for BNC pictures.",
    group: "Pictures", uses: ["image"], home: true,
    body: `- Set in India: real streets, homes, shops and roads that riders recognise, in natural light. A studio backdrop only when the idea needs it.
- Photorealistic and full-bleed, with an opaque background. No border, no cutout.
- Colours added to the scene stay quiet: near black, charcoal and off white. The vehicle is the colour in the picture.
- Riders wear helmets and ride sensibly.`,
  },
  {
    key: "replies", name: "Replies and conversations", what: "How we answer comments and join other people's posts.",
    group: "Talking to people", uses: ["replies", "conversations"],
    body: `- Answer the actual question first, then say what happens next.
- Write in the language the person used, mixed the same way they mixed it.
- Sound like one person who knows the product. Not marketing, not a help desk. Apologise once at most.
- A complaint gets a plain answer and a way to reach us. Never argue.
- Anything about safety, a legal threat or an injury: do not answer it. Leave it for a person.
- On other people's posts: add something true and useful. No pitch, no link, no hashtags. Mention the product only when someone asks who supplies it.`,
  },
  {
    key: "assistant", name: "Answering on Home", what: "How the question box on the home page answers.",
    group: "Talking to people", uses: ["ask"],
    body: `- Answer first, explanation after. Short for a short question.
- Use what Traction holds whenever it bears on the question, with the real names, dates and numbers.
- Say plainly when Traction does not hold something. Never fill the gap with a guess.
- When something needs a person's decision, say whose and what the choice is.
- When asked for a piece of writing, give the finished piece, ready to copy.`,
  },
  {
    key: "seo", name: "Search and blogs", what: "Keywords, article plans and page checks. Read for every blog, and on Home when you ask.",
    group: "Writing", uses: ["blog"], words: /\b(seo|keywords?|blogs?|articles?|search (ranking|traffic|engine|terms?)|meta (title|description)|google ranking)\b/i,
    body: `- Start from what customers ask, not from the product name. Group searches by intent: learning, comparing, ready to buy.
- One page, one main phrase, plus three to six close relatives. Two pages on the same phrase compete with each other.
- There is no live search-volume tool here. Say so, and never invent volumes.
- Title under about 60 characters with the phrase near the front. Description under about 155, with a reason to click. Answer the question in the first 100 words.
- An article plan gives: the phrase and intent, the reader's problem, a title and two alternatives, headings, the facts needed and their sources, links to our own pages, the call to action, the length.
- Every statistic needs a source. Mark the rest [check].`,
  },
  {
    key: "paid-ads", name: "Paid ads", what: "Campaign plans, ad copy and test ideas. Ask for it on Home.",
    group: "On request", uses: [], words: /\b(ads?|adverts?|advertising|campaigns?|google ads|meta ads|ad copy|ad budget|retargeting|cpc|cpl|roas)\b/i,
    body: `- Before any ad: the goal, the reader, the offer, the page it leads to, the budget and the cost per result we want. If the page or the offer is missing, say so first.
- Meta: one campaign for the goal, two or three audiences, three or four ads each. First 125 characters carry the message; headline about 40.
- Google search: tight keyword groups, headlines up to 30 characters, descriptions up to 90, negative keywords from day one. Count the characters.
- LinkedIn: target by job and company size. Clicks are expensive, so use it for fleets and dealers.
- Give three angles: pain, gain, proof. Test one thing at a time.
- Never invent results, prices or discounts. Nothing here spends money: a person builds and pays for the campaign.`,
  },
  {
    key: "email", name: "Emails", what: "Newsletters and follow-up sequences. Ask for it on Home.",
    group: "On request", uses: [], words: /\b(e-?mails?|newsletters?|mailers?|subject lines?|drip|follow-?up sequence)\b/i,
    body: `- One email, one job, one button.
- Five subject lines under about 45 characters, with one recommended. The preview line carries on from the subject and never repeats it.
- Hook in the first sentence, short paragraphs, one piece of proof, the button, a short sign-off. Write like one person to another.
- For a sequence give a table: number, day, goal, subject, summary, button.
- Only to people who asked to hear from us, always with a way to unsubscribe.
- Never invent a discount, a deadline or a testimonial. Nothing is sent from here: a person sends it.`,
  },
];

export const skillByKey = (key: string): Skill | undefined => SKILLS.find((s) => s.key === key);

/* The text a brand starts from; undefined when the skill is not for that brand at all. */
export const originalFor = (s: Skill, home: boolean): string | undefined => (!s.home || home ? s.body : s.other);

export function skillsFor(use: string, home: boolean): Skill[] {
  return SKILLS.filter((s) => (s.uses as string[]).includes(use) && originalFor(s, home) !== undefined);
}

/* A Home question brings in the specialists it asks for, two at most. Somebody else's email or
   an article in the news sets these off too; an extra playbook does no harm there. */
export function skillsAsked(question: string): Skill[] {
  return SKILLS.filter((s) => s.words?.test(question)).slice(0, 2);
}

export const SKILL_MIN = 20;
export const SKILL_MAX = 8000;
export function tidySkill(raw: unknown): { text: string; error: string } {
  const text = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim() : "";
  if (text.length < SKILL_MIN) return { text, error: "Write a little more, or go back to the original." };
  if (text.length > SKILL_MAX) return { text, error: `That is too long to read before every job. Keep it under ${SKILL_MAX.toLocaleString("en-IN")} characters.` };
  return { text, error: "" };
}

/* How skills are put in front of a job. The job's own instructions come after and win, so an
   edited skill can change how something is written but never what shape the answer comes in. */
export function playbookText(list: { name: string; body: string }[], use: string): string {
  if (!list.length) return "";
  const lead = use === "image"
    ? "How our pictures are made. This is guidance for you, never words to draw. Where it disagrees with the description further down, the description wins."
    : "How this company works. Follow these playbooks in everything below. Where one disagrees with the task, its rules or the shape of the answer, the task wins.";
  return [lead, "", ...list.flatMap((s) => [`## ${s.name}`, s.body, ""]), "# The task", ""].join("\n");
}
