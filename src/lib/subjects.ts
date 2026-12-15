import type { Lesson } from "./syllabus";

/* Subjects beyond marketing: psychology, philosophy, writing, money, thinking, leading.

   The same shape as the marketing course — a short lesson, then a three-question check — so
   the reader, the check and the progress all work unchanged. A subject here is one flat list
   of lessons, with no levels and no level test.

   Adding a subject is adding an entry to SUBJECTS. Three rules: the key is lower-case letters;
   each lesson id is lower-case letters and digits only (it is stored as "lesson:<id>") and is
   not used by any other lesson, the marketing course's included; each lesson has exactly three
   checks of four options. tests/subjects.test.mjs holds all three.

   Only a type import, so a test can read this file on its own. */

export type Subject = {
  key: string;
  label: string;
  /* A word or two for the axis of the learning map. */
  short: string;
  what: string;
  lessons: Lesson[];
};

/* The marketing course is a subject too, but its lessons live in lib/syllabus.ts in levels. */
export const MARKETING_SUBJECT = { key: "marketing", label: "Marketing", short: "Marketing", what: "The marketing course — four levels, from the basics to running a budget." };

export const subjectKind = (key: string) => `subject:${key}`;

export const SUBJECTS: Subject[] = [
  /* ── psychology ──────────────────────────────────────────────────────── */
  {
    key: "psychology", label: "Psychology", short: "Psychology",
    what: "How people notice, remember, decide and form habits — yourself included.",
    lessons: [
      {
        id: "psy1", title: "Attention and memory", minutes: 4,
        short: "People notice very little and remember less. What is simple, repeated and recalled is what stays.",
        points: [
          { h: "Attention is narrow", t: "We can properly attend to one demanding thing at a time. 'Multitasking' is really switching, and every switch costs time and accuracy." },
          { h: "Working memory is small", t: "The mind holds only about four new pieces of information at once. Past that, something falls out. Grouping items into chunks — like a phone number in blocks — lets more through." },
          { h: "Forgetting is fast, then slow", t: "Most of what we learn fades within days unless it is revisited. Coming back to it at widening gaps — a day, a week, a month — is called spaced repetition, and it beats cramming." },
          { h: "Recalling beats re-reading", t: "Trying to pull an answer out of your head strengthens the memory more than reading the page again. That is why each lesson here ends in questions." },
        ],
        example: "A product sheet listing fourteen features asks a dealer to remember fourteen things. He will remember none. Three grouped ideas — range, load, running cost — repeated across the brochure, the post and the sales talk, are what he will repeat to a customer next week.",
        tryThis: "Tomorrow morning, without looking, write down the four points of this lesson. Check what you missed. That is retrieval practice, and it takes two minutes.",
        terms: [["Working memory", "The small mental workspace for what you are thinking about right now"], ["Chunking", "Grouping items so they count as one thing to remember"], ["Spaced repetition", "Revisiting something at widening gaps so it sticks"], ["Retrieval practice", "Learning by recalling, not re-reading"]],
        checks: [
          ["Roughly how many new, unrelated items can working memory hold at once?", ["About four", "About twenty", "About fifty", "There is no limit"], 0, "Research puts it at around four chunks, which is why short grouped lists are remembered and long ones are not."],
          ["Which way of studying leads to the most lasting memory?", ["Reading the notes three times in one evening", "Highlighting the important lines", "Testing yourself, at widening gaps over days and weeks", "Copying the notes out neatly"], 2, "Recalling the material, spaced out over time, strengthens memory more than re-reading or cramming."],
          ["What actually happens when a person 'multitasks' on two demanding jobs?", ["Both get full attention at once", "Attention switches between them, costing time and accuracy", "The brain works twice as fast", "Memory gets better"], 1, "Attention moves back and forth, and each switch has a cost."],
        ],
      },
      {
        id: "psy2", title: "Cognitive biases", minutes: 4,
        short: "The mind uses shortcuts to decide quickly. The shortcuts are useful, and they go wrong in predictable ways.",
        points: [
          { h: "Anchoring", t: "The first number we hear pulls every later estimate towards it, even when that number is arbitrary. The first price in a negotiation matters more than it should." },
          { h: "Confirmation bias", t: "We look for, notice and remember what agrees with what we already think, and explain away the rest. The cure is to ask what would prove us wrong, and go and look for it." },
          { h: "Availability", t: "We judge how common something is by how easily an example comes to mind. One vivid story — a single battery fire in the news — can outweigh a table of statistics." },
          { h: "Loss aversion", t: "A loss hurts more than an equal gain pleases — roughly twice as much in many studies. People will often turn down a fair bet just to avoid the chance of losing." },
        ],
        example: "A fleet owner who is first told 'an electric bike costs ₹30,000 more' anchors on the extra cost. One who is first told 'you are losing ₹3,000 a month on petrol' anchors on the loss. The facts are the same; the first number heard is different.",
        tryThis: "Pick a belief you hold about your customers. Write down one piece of evidence that would change your mind, then spend ten minutes looking for it.",
        terms: [["Heuristic", "A mental shortcut for judging quickly"], ["Anchoring", "Leaning too hard on the first number heard"], ["Confirmation bias", "Favouring evidence that agrees with you"], ["Loss aversion", "Feeling losses more sharply than equal gains"]],
        checks: [
          ["A shop shows a 'was ₹1,999' price next to 'now ₹1,299'. Which bias is it relying on?", ["Availability", "Anchoring", "Confirmation bias", "Hindsight"], 1, "The higher first price becomes the anchor against which the lower one looks cheap."],
          ["You believe short videos always do better, and you only remember the ones that did. This is…", ["Loss aversion", "Anchoring", "Confirmation bias", "Chunking"], 2, "Noticing and remembering only what agrees with a belief is confirmation bias."],
          ["Loss aversion means that…", ["People never take risks", "A loss feels bigger than a gain of the same size", "People forget their losses quickly", "Gains and losses feel the same"], 1, "Losing ₹500 hurts more than finding ₹500 pleases."],
        ],
      },
      {
        id: "psy3", title: "What motivates people", minutes: 4,
        short: "Rewards and pressure move people for a while. Interest, progress and belonging move them for longer.",
        points: [
          { h: "Two kinds of motivation", t: "Extrinsic motivation comes from outside: pay, praise, deadlines, fear. Intrinsic motivation comes from the work itself: it is interesting, or it matters to you." },
          { h: "Three needs", t: "Self-determination theory, built on decades of research, says people are most motivated when three needs are met: autonomy (some say in how they work), competence (getting better at something) and relatedness (feeling part of a group)." },
          { h: "Rewards can backfire", t: "Paying people for something they already enjoy can make them enjoy it less — the task starts to feel like a job done for the reward. Rewards work best for dull, clear tasks, and praise for effort works better than prizes." },
          { h: "Clear goals and feedback", t: "A specific, hard-but-possible goal beats 'do your best'. And people need to see progress: feedback that shows the gap closing keeps effort going." },
        ],
        example: "A delivery rider paid per drop is extrinsically motivated — and will ride whatever earns most per hour. An app that also shows 'you saved ₹2,400 on fuel this month' adds a sense of progress and competence that pay alone does not give.",
        tryThis: "Think of the last task you put real effort into without being asked. Which of the three needs — autonomy, competence, relatedness — did it meet?",
        terms: [["Intrinsic motivation", "Doing something because the activity itself is rewarding"], ["Extrinsic motivation", "Doing something for an outside reward or to avoid a penalty"], ["Autonomy", "Having a real say in how you do your work"]],
        checks: [
          ["Which is an example of intrinsic motivation?", ["Working late to earn a bonus", "Learning to edit video because you find it fascinating", "Finishing a report to avoid a scolding", "Posting daily to win a prize"], 1, "Intrinsic motivation comes from interest in the activity itself, not from a reward or a threat."],
          ["Which three needs does self-determination theory name?", ["Money, status, power", "Food, safety, sleep", "Speed, quality, cost", "Autonomy, competence, relatedness"], 3, "A say in the work, a sense of getting better, and feeling connected to others."],
          ["Which goal is most likely to improve performance?", ["'Do your best this month'", "'Try to post more'", "'Reply to every enquiry within two hours, all of this month'", "'Be more creative'"], 2, "Specific, challenging goals with a clear measure beat vague ones."],
        ],
      },
      {
        id: "psy4", title: "How habits form", minutes: 4,
        short: "A habit is a behaviour that a situation triggers without a decision. Build the situation and the habit follows.",
        points: [
          { h: "Cue, routine, reward", t: "A habit has three parts: a cue (a time, place or feeling), the routine (what you do) and a reward (what you get). Repeat the loop in the same setting and the cue starts the routine by itself." },
          { h: "Make it small and easy", t: "The easier the action, the more likely it is repeated. 'Write one line of tomorrow's caption' survives a bad day; 'write for an hour' does not. Start smaller than feels useful." },
          { h: "If-then plans", t: "Deciding in advance 'when X happens, I will do Y' makes people noticeably more likely to follow through, across many studies. Attach the new habit to something you already do every day." },
          { h: "It takes longer than 21 days", t: "The '21 days' figure is a myth. In one well-known study the average was about 66 days, and it ranged from a few weeks to most of a year. Missing one day did not undo the habit." },
        ],
        example: "A rider who charges 'when the battery is low' forgets and gets stranded. A rider who plugs in 'when I park at home each night' has a cue that happens every day. The second habit is the one a good onboarding message should teach.",
        tryThis: "Write one if-then plan for this week: 'After I [something I already do daily], I will [a two-minute action].' Put it where you will see it.",
        terms: [["Cue", "The trigger that starts a habit"], ["Habit loop", "Cue, routine, reward — repeated until automatic"], ["If-then plan", "A decision made in advance: 'when X, I will do Y'"]],
        checks: [
          ["What are the three parts of the habit loop?", ["Plan, do, review", "Cue, routine, reward", "Goal, effort, result", "Think, feel, act"], 1, "A cue triggers a routine, which earns a reward; repetition makes it automatic."],
          ["Which plan is most likely to turn into a habit?", ["'I will read more this year'", "'I will try to read when I have time'", "'After my morning tea, I will read two pages'", "'I will read fifty books'"], 2, "It is small, specific and tied to a cue that already happens every day."],
          ["How long does a new habit take to become automatic?", ["Exactly 21 days for everyone", "One week", "It never does", "It varies widely — often around two months"], 3, "Studies found an average near 66 days with a wide range; the 21-day figure is a myth."],
        ],
      },
      {
        id: "psy5", title: "Social proof and persuasion", minutes: 4,
        short: "People decide partly by looking at other people. Knowing how persuasion works lets you use it honestly — and notice it being used on you.",
        points: [
          { h: "Social proof", t: "When unsure, we do what people like us are doing. 'Forty fleets in Chennai already run these' reassures more than any specification. The closer the others are to the listener, the stronger the effect." },
          { h: "Reciprocity and liking", t: "We feel a pull to return a favour, and we say yes more easily to people we like and who are like us. Useful help given first — a cost calculator, an honest answer — earns attention later." },
          { h: "Authority and scarcity", t: "We defer to real expertise, and we want what is limited. Both are easy to fake, which is why they are the two principles most abused." },
          { h: "Commitment", t: "People like to act in line with what they have already said or done. A small first step — a test ride, a one-bike trial — makes the bigger step feel consistent." },
        ],
        example: "A testimonial from a fleet manager in the same city, running the same routes, with his name and his numbers, is social proof and authority at once. An invented review or a fake 'only 2 left' is the same technique used dishonestly — and it destroys trust the day it is found out.",
        tryThis: "Look at three ads you saw today. Name the persuasion principle each one leans on, and say whether the claim behind it is likely to be true.",
        terms: [["Social proof", "Taking other people's choices as evidence of what is right"], ["Reciprocity", "The urge to give back to someone who gave first"], ["Scarcity", "Wanting something more because there is little of it"]],
        checks: [
          ["'Join 2,000 riders who already switched' relies on which principle?", ["Scarcity", "Reciprocity", "Social proof", "Authority"], 2, "It points to what many others have already done."],
          ["Social proof is strongest when the people shown are…", ["Similar to the person deciding", "Famous but unrelated", "From another country", "Anonymous"], 0, "We follow the lead of people we see as like ourselves."],
          ["What separates honest persuasion from manipulation?", ["Honest persuasion never uses emotion", "Manipulation is always illegal", "Honest persuasion rests on claims that are true", "There is no difference"], 2, "The same principles apply; what differs is whether the proof, the scarcity or the authority is real."],
        ],
      },
      {
        id: "psy6", title: "Emotion and decisions", minutes: 4,
        short: "Feelings are not the opposite of good decisions — they are part of how every decision gets made. The skill is knowing when to slow down.",
        points: [
          { h: "Fast and slow thinking", t: "Psychologist Daniel Kahneman describes two modes: a fast, automatic, emotional one that handles most of life, and a slow, effortful, deliberate one we use for hard problems. The fast one is usually in charge." },
          { h: "Feelings as information", t: "We often judge risk and benefit by how something makes us feel, then find reasons. If we like a thing, we see it as safer and more useful than it is." },
          { h: "No emotion, no decision", t: "People with damage to the brain areas that connect emotion to reasoning can list pros and cons for hours and still not choose. Emotion is what makes one option matter more than another." },
          { h: "Hot and cold states", t: "When calm, we underestimate how differently we will act when angry, tired or excited — and the reverse. Big decisions made in a hot state are the ones most often regretted." },
        ],
        example: "A buyer rarely chooses a vehicle from the specification table. He feels safe with a brand, proud of how it looks, or afraid of being stranded — and then uses the numbers to justify it. A message that answers the fear ('service within a day, in writing') does more than one more number.",
        tryThis: "Next time you feel a strong pull to reply to a message at once, write the reply, wait an hour, and read it again before sending.",
        terms: [["Fast thinking", "Quick, automatic, intuitive judgement"], ["Slow thinking", "Deliberate, effortful reasoning"], ["Affect", "The good-or-bad feeling something gives you"]],
        checks: [
          ["In Kahneman's description, which mode of thinking handles most everyday choices?", ["The slow, deliberate one", "The fast, automatic one", "Neither", "Both equally"], 1, "Fast thinking runs by default; slow thinking steps in only when effort is needed."],
          ["People who cannot connect emotion to reasoning tend to…", ["Decide faster and better", "Stop having opinions", "Struggle to make even simple choices", "Take more risks"], 2, "Without feelings to weight the options, choosing between them becomes very hard."],
          ["When is the best time to make a big, hard-to-reverse decision?", ["While angry, so it is honest", "Late at night after a long day", "Straight after exciting news", "When calm, after some time has passed"], 3, "Strong emotional states distort judgement in ways we fail to predict."],
        ],
      },
    ],
  },

  /* ── philosophy ──────────────────────────────────────────────────────── */
  {
    key: "philosophy", label: "Philosophy", short: "Philosophy",
    what: "Asking better questions, reasoning soundly, acting well and knowing what you know.",
    lessons: [
      {
        id: "phi1", title: "Socratic questioning", minutes: 4,
        short: "Socrates taught by asking, not telling. A good question exposes what we have assumed without noticing.",
        points: [
          { h: "Start from not knowing", t: "Socrates, in Athens some 2,400 years ago, said his only advantage was knowing how much he did not know. The method begins by treating your own view as something to test, not defend." },
          { h: "Ask what is meant", t: "'What do we mean by a good post?' Most disagreements turn out to be two people using one word for two things. Pin the meaning down first." },
          { h: "Ask for reasons and assumptions", t: "'Why do we think that? What are we taking for granted? What would we expect to see if it were false?' Each answer earns another question." },
          { h: "Ask what follows", t: "'If that is true, what else must be true? What happens next?' Following a claim to its consequences often shows whether it can stand." },
        ],
        example: "'Our customers want more range.' What do we mean by customers — riders or fleet owners? How do we know — who said it, and how many? What daily distance do they actually ride? Three questions in, the claim may become 'riders worry about range; fleet data shows most do under 80 km a day'. That is a different brief.",
        tryThis: "Take one sentence your team repeats often. Ask five 'why' or 'how do we know' questions in a row and write down each answer.",
        terms: [["Socratic method", "Finding the truth through a chain of questions"], ["Assumption", "Something taken as true without being checked"], ["Definition", "A statement of exactly what a word is being used to mean"]],
        checks: [
          ["What is the main purpose of Socratic questioning?", ["To win the argument", "To make the other person look foolish", "To test ideas and reach a clearer understanding", "To avoid giving an opinion"], 2, "The questions are a tool for examining a belief, your own included, not for scoring points."],
          ["Which of these is a Socratic question?", ["'Isn't that obviously wrong?'", "'What are we assuming when we say that?'", "'Can we just move on?'", "'Who cares?'"], 1, "It asks for the hidden assumption behind a claim without attacking the person."],
          ["Why ask what a word means before debating a claim?", ["People often use the same word for different things", "It wastes time usefully", "Definitions never change", "It makes the meeting longer"], 0, "Many disagreements dissolve once both sides see they meant different things."],
        ],
      },
      {
        id: "phi2", title: "Logic and fallacies", minutes: 5,
        short: "An argument is reasons given for a conclusion. Logic tells you whether the reasons actually support it.",
        points: [
          { h: "Premises and conclusion", t: "Every argument has premises (the reasons) and a conclusion (what they are meant to show). To judge one, first write it out in that form." },
          { h: "Valid and sound", t: "An argument is valid if the conclusion must follow when the premises are true. It is sound if it is valid and the premises really are true. A valid argument built on a false premise still proves nothing." },
          { h: "Attacks that miss", t: "Ad hominem attacks the person instead of the claim. A straw man attacks a weaker version of what was said. Neither touches the real argument." },
          { h: "False patterns", t: "A false dilemma offers two options when there are more. Post hoc assumes that because B came after A, A caused B. Appeal to popularity says it is true because many believe it." },
        ],
        example: "'We ran the new ad and sales rose, so the ad worked' is post hoc reasoning — a festival, a price cut or a competitor's stock-out may have done it. 'Either we discount or we lose the deal' is a false dilemma: better service terms or a trial are other options.",
        tryThis: "Find one claim in today's news or your inbox. Write its premises and conclusion in three lines. Does the conclusion really follow?",
        terms: [["Premise", "A reason offered in support of a conclusion"], ["Valid", "The conclusion follows if the premises are true"], ["Sound", "Valid, and the premises are in fact true"], ["Fallacy", "A common pattern of faulty reasoning"]],
        checks: [
          ["'You cannot trust her view on pricing — she only joined last month.' Which fallacy is this?", ["Straw man", "Ad hominem", "False dilemma", "Post hoc"], 1, "It attacks the person and says nothing about whether her view is right."],
          ["An argument is sound when…", ["Many people agree with it", "It is stated with confidence", "The conclusion is something you like", "It is valid and its premises are true"], 3, "Validity is about the form; soundness adds that the premises are actually true."],
          ["'Enquiries went up after we changed the logo, so the logo caused it.' The mistake is…", ["Assuming that what came first was the cause", "Attacking the designer", "Offering only two options", "Quoting an expert"], 0, "Coming after something is not the same as being caused by it — that is the post hoc fallacy."],
        ],
      },
      {
        id: "phi3", title: "Ethics in business", minutes: 4,
        short: "Ethics is thinking clearly about what we ought to do. Three old questions cover most hard cases at work.",
        points: [
          { h: "What are the consequences?", t: "One tradition judges an act by its results: who is helped, who is harmed, and by how much? Count everyone affected, not only the company." },
          { h: "What is my duty?", t: "Another says some things are right or wrong whatever the result: keep promises, do not deceive, do not use people merely as tools. A useful test: could I accept everyone acting this way?" },
          { h: "What would a good person do?", t: "A third looks at character: honesty, fairness, courage. Ask what someone you respect would do — and what doing this, repeatedly, would make you." },
          { h: "Practical tests", t: "Would I be comfortable if this were on the front page? Would I say it to the customer's face? Would I accept it if I were on the other side? If any answer is no, stop and think." },
        ],
        example: "A range figure measured in ideal test conditions is legal to print. A rider carrying a load in summer traffic will get less. Stating the real-world range beside the test figure costs some shine now and earns trust for years; hiding it fails all three questions.",
        tryThis: "Take one claim in a recent post or brochure. Put it through the three questions and the front-page test. Would you change a word?",
        terms: [["Ethics", "Reasoned thinking about right and wrong action"], ["Consequences", "The results of an act for everyone affected"], ["Duty", "What one is bound to do whatever the outcome"], ["Integrity", "Acting the same way whether or not anyone is watching"]],
        checks: [
          ["Judging an action only by who it helps and harms is thinking about…", ["Character", "Duty", "Consequences", "Tradition"], 2, "The consequences view weighs the results for everyone affected."],
          ["The 'front page test' asks…", ["Whether the action is legal", "Whether you would be comfortable if everyone could read about it", "Whether it will get good press", "Whether a competitor does it"], 1, "If you would not want it made public, that is a sign something is wrong."],
          ["A claim is legally allowed but leaves customers with a false impression. Ethically, it is…", ["Fine, because it is legal", "Fine, if competitors do it too", "Only a problem if someone complains", "A problem, because it deceives"], 3, "Legal and right are not the same; deceiving people fails the duty and character tests even when the law permits it."],
        ],
      },
      {
        id: "phi4", title: "Stoicism for work", minutes: 4,
        short: "The Stoics taught one main skill: put your effort into what is up to you, and meet the rest calmly.",
        points: [
          { h: "What is up to you", t: "Epictetus, a former slave who became a teacher, split the world in two: our own judgements and actions are up to us; everything else — other people, results, luck — is not. Effort belongs on the first." },
          { h: "Events and judgements", t: "It is not the thing itself that upsets us but what we tell ourselves about it. A rejected idea is an event; 'I am no good at this' is a judgement, and it can be examined." },
          { h: "Rehearse what could go wrong", t: "The Stoics imagined setbacks in advance — not to worry, but to prepare and to be less shaken when they came. A plan made calmly beats one made in a panic." },
          { h: "Not coldness", t: "Stoicism is not hiding feelings or putting up with anything. It is about not being ruled by feelings, and about acting well — fairly, bravely, with self-control — whatever happens." },
        ],
        example: "Before a launch you control the quality of the film, the checks on every claim and the time it goes out. You do not control the algorithm, the news that day or a competitor's announcement. Judge yourself on the first list; learn from the second without taking it personally.",
        tryThis: "Write down something at work that is bothering you. Draw two columns — 'up to me' and 'not up to me' — and sort every part of it. Pick one action from the first column.",
        terms: [["Stoicism", "An ancient philosophy of calm, reasoned action"], ["Dichotomy of control", "Separating what is up to you from what is not"], ["Judgement", "The meaning you give to an event"]],
        checks: [
          ["According to the Stoics, which of these is up to you?", ["Whether the campaign goes viral", "What your manager thinks of you", "How carefully you prepared", "The weather on shoot day"], 2, "Your own effort and choices are yours; outcomes and other people's opinions are not."],
          ["The Stoic practice of imagining setbacks in advance is meant to…", ["Prepare you and make you less shaken if they happen", "Make you anxious", "Bring bad luck", "Stop you from starting"], 0, "Thinking it through calmly means you have a plan and are not caught off guard."],
          ["Which is the best description of Stoicism?", ["Never feeling anything", "Accepting whatever anyone does to you", "Avoiding all difficulty", "Not being ruled by feelings, and acting well regardless"], 3, "It is about good judgement and action, not about having no emotions."],
        ],
      },
      {
        id: "phi5", title: "How we know what we know", minutes: 4,
        short: "Believing something does not make it knowledge. Good thinkers hold each belief only as firmly as the evidence allows.",
        points: [
          { h: "Belief and knowledge", t: "Philosophers have long said knowledge needs more than belief: the belief must be true, and you must have good reason for it. A lucky guess that turns out right was not knowledge." },
          { h: "Where knowledge comes from", t: "We learn from what we observe, from what we reason out, and — for most of what we know — from what others tell us. Each can fail: senses mislead, reasoning slips, sources are wrong or biased." },
          { h: "Can it be tested?", t: "Karl Popper argued that a good claim about the world takes a risk: it says what we should not see if it is true. 'This will work sooner or later' can never be shown wrong, so it tells us nothing." },
          { h: "Match confidence to evidence", t: "David Hume's advice: a wise person proportions belief to the evidence. Say 'I am fairly sure' when you are, and 'I do not know' when you do not. Be ready to change your mind." },
        ],
        example: "'Dealers prefer the red one.' Is that knowledge? If it rests on one dealer's remark, it is a belief. If it rests on orders from thirty dealers over six months, it is much closer to knowledge. Ask every time: who observed this, how many times, and could they be wrong?",
        tryThis: "Write three things you 'know' about your market. Beside each, note how you know it: saw it yourself, worked it out, or were told. How sure should you be of each?",
        terms: [["Epistemology", "The study of knowledge and how we come to have it"], ["Evidence", "What gives a reason to think a claim is true"], ["Testable claim", "One that some possible observation could show to be wrong"], ["Testimony", "Knowledge taken from what others tell us"]],
        checks: [
          ["You guess a competitor's launch date and happen to be right. Did you know it?", ["Yes — you were right", "No — a true belief without good reason is not knowledge", "Yes — if you felt sure", "Only if nobody else guessed"], 1, "Knowledge needs good grounds, not just a belief that turns out true."],
          ["Which claim can be tested?", ["'Good things come to those who wait'", "'This design just feels right'", "'Everything happens for a reason'", "'Posts with a question in the first line get more comments than those without'"], 3, "It says what we should observe, so data could show it to be wrong."],
          ["'Proportion your belief to the evidence' means…", ["Believe nothing", "Believe whatever most people believe", "Hold a belief only as strongly as the evidence supports", "Always trust your first impression"], 2, "Strong evidence earns strong confidence; thin evidence earns a tentative view."],
        ],
      },
      {
        id: "phi6", title: "Meaning and purpose", minutes: 4,
        short: "What makes work — and a life — worth it? Philosophers have given several answers, and they agree more than you might expect.",
        points: [
          { h: "Means and ends", t: "Some things we want for the sake of something else: money, a title. Some we want for themselves: friendship, understanding, doing a thing well. It helps to know which of your goals are which." },
          { h: "Flourishing", t: "Aristotle held that the good life is not a feeling but an activity: using your abilities well, over a whole life, among other people. He called it eudaimonia — often translated as flourishing." },
          { h: "Meaning is found, not handed over", t: "Viktor Frankl, a psychiatrist who survived the Nazi camps, wrote that people find meaning in three ways: through work or a deed, through love and encounter, and through the stance they take towards suffering they cannot avoid." },
          { h: "Purpose in ordinary work", t: "Purpose need not be grand. Knowing who is helped by your work, doing it with care, and getting better at it are what most people mean when they say a job is meaningful." },
        ],
        example: "'Post three times a week' is a task. 'Help a delivery rider earn more and breathe cleaner air on his route' is a purpose. The same Tuesday post serves both — but only the second gives a reason to care whether it is any good.",
        tryThis: "Write one sentence that finishes: 'My work matters to ______ because ______.' If it is hard to write, ask a colleague or a customer how they would finish it.",
        terms: [["Intrinsic good", "Something valued for its own sake"], ["Instrumental good", "Something valued for what it leads to"], ["Eudaimonia", "Aristotle's word for a flourishing, well-lived life"]],
        checks: [
          ["Which of these is usually wanted as a means to something else?", ["Friendship", "Understanding", "Money", "Doing a thing well"], 2, "Money is valued for what it buys; the others are commonly valued for themselves."],
          ["For Aristotle, a flourishing life is mainly a matter of…", ["Using your abilities well over a lifetime", "Feeling pleasure as often as possible", "Owning many things", "Being famous"], 0, "Eudaimonia is activity done well, not a passing feeling."],
          ["According to Viktor Frankl, meaning can be found through…", ["Wealth, rank and comfort", "Work, love, and the attitude taken to unavoidable suffering", "Avoiding all difficulty", "Luck alone"], 1, "Those are the three sources he describes in Man's Search for Meaning."],
        ],
      },
    ],
  },

  /* ── communication and writing ───────────────────────────────────────── */
  {
    key: "communication", label: "Communication & writing", short: "Writing",
    what: "Saying what you mean so that a busy person understands it the first time.",
    lessons: [
      {
        id: "com1", title: "Your reader and your point", minutes: 3,
        short: "Before you write a word, know two things: who is reading, and the one thing you need them to take away.",
        points: [
          { h: "Who is reading?", t: "What do they already know? What do they care about? How much time do they have? A message to your manager, a dealer and a rider about the same thing should be three different messages." },
          { h: "One point", t: "If you cannot say your message in one sentence, you are not ready to write. Write that sentence first. Everything else either supports it or goes." },
          { h: "What should they do?", t: "Most work writing wants an action: approve, reply, choose, come. Say exactly what, and by when. A reader should never have to guess what you are asking." },
          { h: "Their words, not yours", t: "Use the words the reader uses. Inside the company we say 'SKU' and 'TCO'; a fleet owner says 'model' and 'what it costs me a month'." },
        ],
        example: "To a dealer: 'The Challenger price changes on 1 March. Orders placed before then keep the old price. Please send pending orders by 26 February.' Who it is for, the point and the action — in three sentences.",
        tryThis: "Take the last long message you sent. Write its point in one sentence and its ask in another. Could you have sent just those two?",
        terms: [["Audience", "The particular people you are writing for"], ["Main point", "The one thing the reader must take away"], ["Call to action", "The next step you want the reader to take"]],
        checks: [
          ["What should you settle before writing anything?", ["The font and the layout", "How long it should be", "Who the reader is and the one point they must get", "A clever opening line"], 2, "Reader and point decide everything else — length, words, order."],
          ["You cannot state your message in one sentence. What does that tell you?", ["The topic is too important to shorten", "You are not yet clear on what you want to say", "You should write more", "The reader will work it out"], 1, "Unclear writing usually comes from unclear thinking."],
          ["Which is the clearest request?", ["'Please look into this when you can'", "'Thoughts?'", "'Let us discuss sometime'", "'Please approve the attached poster by 4 pm Thursday'"], 3, "It says exactly what is wanted and by when."],
        ],
      },
      {
        id: "com2", title: "Plain words, short sentences", minutes: 4,
        short: "Clear writing is not simple thinking. It is hard thinking made easy for someone else.",
        points: [
          { h: "Use the everyday word", t: "'Use' not 'utilise', 'help' not 'facilitate', 'about' not 'with regard to'. The short word is read faster and misread less." },
          { h: "One idea per sentence", t: "Aim for an average of fifteen to twenty words. When a sentence has two 'ands' and a 'which', break it in two." },
          { h: "Say who does what", t: "'We will deliver the bikes on Monday' beats 'The bikes will be delivered on Monday' — the reader knows who is responsible. Put the doer first and the action in the verb." },
          { h: "Be concrete", t: "'Saves about ₹3,000 a month on fuel' beats 'offers significant savings'. A number, a name or an example is what the reader remembers and trusts." },
        ],
        example: "Before: 'It is anticipated that the implementation of the new charging solution will facilitate enhanced operational efficiency.' After: 'The new charger fills a battery in three hours instead of five, so each bike can do one more shift.'",
        tryThis: "Take one paragraph you wrote this week. Cut every word that does no work, swap long words for short ones, and count how much shorter it gets.",
        terms: [["Plain language", "Writing the reader understands on first reading"], ["Active voice", "The doer comes first: 'we shipped it'"], ["Passive voice", "The doer is hidden or last: 'it was shipped'"], ["Jargon", "Specialist words outsiders do not know"]],
        checks: [
          ["Which sentence is in the active voice?", ["The report was sent by the team", "Mistakes were made", "The team sent the report", "The decision has been taken"], 2, "The doer — the team — comes first and performs the action."],
          ["Which is the more concrete claim?", ["'Charges from empty in about four hours'", "'Offers class-leading charging convenience'", "'Delivers a superior experience'", "'Provides best-in-class value'"], 0, "It gives a fact the reader can picture and check."],
          ["A sentence has run past forty words. The best fix is usually to…", ["Add more commas", "Put it in bold", "Use longer words to sound precise", "Split it into two or three sentences"], 3, "One idea per sentence is easier to follow than one long chain."],
        ],
      },
      {
        id: "com3", title: "Put the main point first", minutes: 4,
        short: "Busy people read the top and skim the rest. So the top must carry the message by itself.",
        points: [
          { h: "Conclusion, then reasons", t: "Start with the answer or the ask, then give the reasons, then the detail. This is the opposite of how we work things out, which is why it takes a deliberate rewrite." },
          { h: "The first two lines", t: "Many readers stop there, and a phone shows only that much in a notification. If they read nothing else, would they know what you want?" },
          { h: "Group and label", t: "Sort supporting points into two to four groups and give each a plain heading or opening phrase. Lists are for things that really are parallel." },
          { h: "A subject line that says it", t: "'Poster for approval — needed by Thursday' tells the reader what it is and what to do before they open it. 'Update' tells them nothing." },
        ],
        example: "Weak: three paragraphs of background, then 'so we may need more budget'. Strong: 'I am asking for ₹40,000 more for the Pune launch. It adds two dealer events that brought 30 leads each last time. Details below.'",
        tryThis: "Open a long email you received. Find the sentence that holds the real point. How far down is it? Rewrite the first two lines so it comes first.",
        terms: [["Bottom line up front", "Stating the conclusion or request before the detail"], ["Skimming", "Reading only headings and first lines"], ["Subject line", "The title of an email — the first thing read"]],
        checks: [
          ["In a work message, where should the main point or request go?", ["At the very end, after the background", "In the middle", "In the first line or two", "In an attachment"], 2, "Most readers decide from the opening whether and how to act."],
          ["Which subject line is the most useful?", ["'Hi'", "'Quick question'", "'Update'", "'Budget approval needed by Friday — Pune launch'"], 3, "It says what the message is about and what is needed, before it is opened."],
          ["Why is leading with the conclusion hard?", ["It is the reverse of the order in which we worked it out", "It is considered rude", "It takes more words", "Readers dislike it"], 0, "We reach conclusions last, so we tend to write them last unless we rewrite."],
        ],
      },
      {
        id: "com4", title: "Listening and asking", minutes: 4,
        short: "Half of communication is taking in what the other person means. Most of us are worse at it than we think.",
        points: [
          { h: "Listen to understand", t: "Most people listen while preparing their reply. Try to hold your answer until the other person has finished, and notice how much more you hear." },
          { h: "Say it back", t: "'So what you are saying is…' in your own words. It shows you listened, catches misunderstandings early, and often prompts the speaker to add what really matters." },
          { h: "Open questions", t: "Questions starting with 'what', 'how' or 'tell me about' invite a full answer. 'Do you like it?' gets a yes or no. 'What would you change?' gets information." },
          { h: "Silence is useful", t: "After a question, wait. People often give their most honest answer after a pause, and rushing to fill it loses that." },
        ],
        example: "A dealer says, 'Customers find it expensive.' A poor listener starts defending the price. A good one asks, 'What are they comparing it with?' — and learns that it is the monthly instalment, not the sticker price, that is the trouble. That is a different problem with a different fix.",
        tryThis: "In your next conversation, say back the other person's main point in your own words before you give your view. Notice their reaction.",
        terms: [["Active listening", "Giving full attention and checking you have understood"], ["Paraphrasing", "Saying back what you heard in your own words"], ["Open question", "One that cannot be answered with yes or no"]],
        checks: [
          ["Which is an open question?", ["'Did you like the poster?'", "'What would make this poster more useful to you?'", "'Is Thursday fine?'", "'Shall I send it?'"], 1, "It cannot be answered with yes or no, so it draws out real information."],
          ["Why say back what someone has told you?", ["To fill the time", "To show that you are in charge", "To check you understood, and show you listened", "To correct their grammar"], 2, "Paraphrasing catches misunderstandings before they cause trouble."],
          ["A common barrier to listening well is…", ["Preparing your reply while the other person is still talking", "Taking notes", "Asking a follow-up question", "Pausing before you answer"], 0, "Attention spent on your own answer is attention not given to theirs."],
        ],
      },
      {
        id: "com5", title: "Editing your own work", minutes: 4,
        short: "Good writing is rewritten. The first draft is for you; the edit is for the reader.",
        points: [
          { h: "Leave a gap", t: "Step away — an hour, or overnight for anything important. You will come back reading what is on the page, not what you meant to put there." },
          { h: "Cut first", t: "Most drafts improve by losing a fifth of their words. Remove the warm-up paragraph, repeated points and filler like 'in order to', 'basically' and 'it should be noted that'." },
          { h: "Read it aloud", t: "Your ear catches what your eye skips: the sentence that runs out of breath, the word used three times, the step that is missing." },
          { h: "Check the facts last", t: "Names, numbers, dates, prices, links. A wrong figure does more damage than a clumsy sentence, and it is the one mistake readers always notice." },
        ],
        example: "A caption says 'upto 120 kms range' in one line and '110 km' in the next, and spells the dealer's name two ways. None of it is a writing problem; all of it is caught by a slow last read that checks every number and name against the source.",
        tryThis: "Before you send your next important message, read it aloud once and cut at least three words from every paragraph.",
        terms: [["Draft", "A version written to be improved"], ["Filler", "Words that add length but no meaning"], ["Proofreading", "The final check for errors in spelling, numbers and names"]],
        checks: [
          ["Why wait before editing something you have just written?", ["So that you forget the topic", "It is a rule of grammar", "To make it longer", "So that you read what is actually there, not what you meant"], 3, "Distance lets you see the text as a reader will."],
          ["What does reading a draft aloud help you find?", ["Clumsy sentences, repeated words and missing steps", "The right font", "A better title only", "Nothing that silent reading misses"], 0, "Hearing the words exposes problems the eye slides over."],
          ["In the final check, what matters most?", ["Adding more adjectives", "That names, numbers, dates and links are correct", "Making it sound formal", "Using longer sentences"], 1, "Factual errors damage trust more than style does."],
        ],
      },
      {
        id: "com6", title: "Speaking and presenting", minutes: 4,
        short: "A talk is not a document read aloud. Listeners cannot re-read, so give them less, more clearly, and say it more than once.",
        points: [
          { h: "One message", t: "Decide the single sentence you want people to repeat afterwards. Open with it, support it, and close with it." },
          { h: "Three parts", t: "Listeners hold on to about three things. Shape the talk as three points, each with one example or number. A short story is remembered far longer than a list." },
          { h: "Slides support, you present", t: "One idea per slide, few words, large type. If the slide can be read without you, the audience will read instead of listening." },
          { h: "Rehearse aloud", t: "Run through it out loud at least twice, with a timer. Nerves are normal; knowing your first two sentences by heart gets you past the hardest moment." },
        ],
        example: "A five-minute update to dealers. One message: 'the new battery warranty is five years'. Three parts: what it covers, what it means for their customers, what to say when asked. Three slides, one line each — and the claim form shown on screen at the end.",
        tryThis: "Take your next update, however small. Write the one sentence you want remembered, then three supporting points. Say it aloud once before the meeting.",
        terms: [["Key message", "The one sentence the audience should remember"], ["Rule of three", "Grouping ideas in threes, which listeners retain best"], ["Rehearsal", "Practising aloud, as you will actually deliver it"]],
        checks: [
          ["How does a talk differ from a written report?", ["Listeners cannot go back and re-read, so it must be simpler and repeat its point", "A talk should hold more detail", "A talk needs no structure", "There is no real difference"], 0, "A listener gets one pass, so clarity and repetition matter more."],
          ["Which slide helps the audience most?", ["A full page of small text", "Eight bullet points with sub-bullets", "A spreadsheet pasted in whole", "One idea in a few large words"], 3, "A simple slide keeps attention on the speaker and the point."],
          ["What is the most useful way to prepare for a presentation?", ["Reading the slides silently", "Saying it aloud, timed, at least twice", "Adding more slides", "Memorising every word of a script"], 1, "Rehearsing aloud shows what runs long and what is unclear, and steadies the nerves."],
        ],
      },
    ],
  },

  /* ── business and finance basics ─────────────────────────────────────── */
  {
    key: "business", label: "Business & finance basics", short: "Business",
    what: "How a company makes money, where it goes, and how to read the numbers.",
    lessons: [
      {
        id: "biz1", title: "Revenue, cost and profit", minutes: 3,
        short: "A business takes money in, pays money out, and keeps the difference. Everything else in finance is detail on that.",
        points: [
          { h: "Revenue", t: "The money earned from selling goods or services in a period, before any costs. It is also called sales, turnover or the top line." },
          { h: "Costs", t: "What was spent to earn that revenue: materials, wages, rent, marketing, interest, tax. Every rupee of cost comes out of revenue." },
          { h: "Profit", t: "Revenue minus costs. Gross profit takes off only the direct cost of what was sold. Net profit takes off everything, and is called the bottom line." },
          { h: "Fixed and variable", t: "Variable costs rise with each unit made or sold — a battery, a tyre. Fixed costs stay the same whatever the volume — rent, salaries. The mix decides how profit behaves as sales change." },
        ],
        example: "A company sells 100 bikes at ₹1,00,000 each: revenue ₹1 crore. Parts and assembly cost ₹75,000 a bike: gross profit ₹25 lakh. Rent, salaries and marketing take ₹18 lakh: ₹7 lakh is left before interest and tax.",
        tryThis: "Pick a small business you know — a tea stall, a salon. List its revenue, two variable costs and two fixed costs.",
        terms: [["Revenue", "Money earned from sales, before costs"], ["Gross profit", "Revenue minus the direct cost of what was sold"], ["Net profit", "What is left after every cost"], ["Fixed cost", "A cost that does not change with volume"]],
        checks: [
          ["A firm sells goods for ₹10 lakh. They cost ₹6 lakh to make and other expenses are ₹3 lakh. What is the net profit?", ["₹4 lakh", "₹1 lakh", "₹7 lakh", "₹10 lakh"], 1, "10 − 6 − 3 = ₹1 lakh. The ₹4 lakh figure is the gross profit."],
          ["Which of these is a variable cost for a bike maker?", ["Factory rent", "The accountant's salary", "The battery fitted to each bike", "The annual software licence"], 2, "It rises with every extra bike made; the others stay the same."],
          ["What does 'the top line' mean?", ["Revenue", "Net profit", "Tax paid", "Cash in the bank"], 0, "Revenue is the first line of the profit and loss statement; net profit is the bottom line."],
        ],
      },
      {
        id: "biz2", title: "Margin, markup and discounts", minutes: 4,
        short: "Margin is the share of the price you keep. It is the number that tells you whether a sale was worth making.",
        points: [
          { h: "Gross margin", t: "Price minus direct cost, divided by price. A bike sold at ₹1,00,000 that costs ₹80,000 to make has a gross margin of 20%." },
          { h: "Markup is not margin", t: "Markup is the same profit divided by cost. Here ₹20,000 ÷ ₹80,000 = 25%. Same rupees, different base — mixing them up is one of the most common pricing mistakes." },
          { h: "Discounts come out of profit", t: "A 10% discount on that bike takes ₹10,000 off the price and all of it off the profit: ₹20,000 becomes ₹10,000. You now need to sell twice as many to earn the same." },
          { h: "Volume and margin", t: "Profit is margin times volume. A low-margin product needs high volume; a high-margin one can live on fewer sales. Know which game you are in before you set a price or a promotion." },
        ],
        example: "A festival offer of ₹10,000 off looks like '10% off'. On a 20% margin it gives away half the gross profit on every bike. The offer only pays for itself if it at least doubles the number sold — a question worth asking before the poster is made.",
        tryThis: "A product costs ₹600 and sells for ₹1,000. Work out the margin and the markup. Then work out the profit after a 20% discount.",
        terms: [["Gross margin", "Profit as a share of the selling price"], ["Markup", "Profit as a share of cost"], ["Discount", "A cut in price, which comes straight out of profit"], ["Volume", "The number of units sold"]],
        checks: [
          ["An item costs ₹80 and sells for ₹100. What is the gross margin?", ["25%", "80%", "20%", "100%"], 2, "Profit ₹20 ÷ price ₹100 = 20%. The 25% figure is the markup on cost."],
          ["The same item: what is the markup?", ["20%", "10%", "80%", "25%"], 3, "Profit ₹20 ÷ cost ₹80 = 25%."],
          ["On a product with a 20% margin, a 10% price discount cuts the profit per unit by…", ["Half", "A tenth", "A fifth", "Nothing"], 0, "The discount equals half of the 20% that was profit, so profit per unit halves."],
        ],
      },
      {
        id: "biz3", title: "Cash is not profit", minutes: 4,
        short: "A company can be profitable on paper and still run out of money. Timing is the reason.",
        points: [
          { h: "Profit is recorded, cash is received", t: "A sale counts as revenue when it is made, even if the customer pays 60 days later. Profit says the business is viable; cash says whether it can pay salaries on the first." },
          { h: "Money owed and owing", t: "Receivables are what customers owe you. Payables are what you owe suppliers. Inventory is cash sitting on a shelf. All three sit between profit and the bank balance." },
          { h: "Working capital", t: "The money tied up in running the business day to day: stock plus receivables, minus payables. A fast-growing company needs more of it, which is why growth can cause a cash crisis." },
          { h: "Shorten the cycle", t: "Collect sooner, hold less stock, agree fair but longer terms with suppliers. The fewer days between paying out and getting paid, the less cash the business needs." },
        ],
        example: "A fleet orders 50 bikes on 60-day credit. The sale is booked today and profit looks good. But the batteries were paid for last month and salaries are due next week. Until the fleet pays, the company has spent cash and received none.",
        tryThis: "Think of a big order. Draw a line and mark when the company pays for parts, when it delivers, and when it is paid. How many days is the gap?",
        terms: [["Cash flow", "Money actually coming in and going out"], ["Receivables", "Money customers owe for sales already made"], ["Payables", "Money owed to suppliers"], ["Working capital", "Cash tied up in day-to-day operations"]],
        checks: [
          ["A company makes a large sale on 90 days' credit. What happens today?", ["Profit and cash both rise", "Profit is recorded, but no cash has arrived", "Cash rises but profit does not", "Nothing is recorded"], 1, "Revenue is recognised at the sale; the cash comes when the customer pays."],
          ["What are receivables?", ["Money owed to suppliers", "Stock in the warehouse", "Loans from the bank", "Money customers owe the company"], 3, "They are sales made but not yet paid for."],
          ["Why can fast growth cause a cash shortage?", ["More stock and unpaid invoices tie up cash before customers pay", "Growth always lowers prices", "Banks stop lending to growing firms", "Profit falls when sales rise"], 0, "Growth needs more working capital, and that cash goes out before it comes back."],
        ],
      },
      {
        id: "biz4", title: "Unit economics and break-even", minutes: 4,
        short: "Does each sale make money, and how many sales cover the fixed costs? Two questions every business must be able to answer.",
        points: [
          { h: "Contribution per unit", t: "Price minus the variable cost of one unit. It is what each sale contributes towards the fixed costs and, after that, to profit." },
          { h: "Break-even", t: "Fixed costs divided by contribution per unit gives the number of units at which the business neither gains nor loses. Below it, every month is a loss; above it, each extra unit is profit." },
          { h: "Unit economics", t: "The money made or lost on one unit or one customer, with everything counted — including what it cost to win them. If one unit loses money, selling more loses more." },
          { h: "What moves the number", t: "Raise the price, lower the variable cost, or cut fixed costs. Each shifts break-even. Checking the sum before a decision shows which lever matters most." },
        ],
        example: "Fixed costs are ₹50 lakh a month. Each bike sells for ₹1,00,000 with ₹80,000 of variable cost, so it contributes ₹20,000. Break-even is 50,00,000 ÷ 20,000 = 250 bikes a month. A ₹5,000 discount cuts the contribution to ₹15,000 and pushes break-even to 334.",
        tryThis: "A stall has fixed costs of ₹30,000 a month and earns ₹20 a plate after ingredients. How many plates must it sell to break even?",
        terms: [["Contribution", "Price minus variable cost, per unit"], ["Break-even point", "The sales level where total revenue equals total cost"], ["Unit economics", "Profit or loss on a single unit or customer"]],
        checks: [
          ["Fixed costs are ₹2,00,000 a month and each unit contributes ₹500. What is the break-even volume?", ["100 units", "1,000 units", "400 units", "4,000 units"], 2, "2,00,000 ÷ 500 = 400 units."],
          ["What is contribution per unit?", ["Price minus the variable cost of one unit", "Price minus every cost of the company", "Total revenue", "Fixed cost per unit"], 0, "It is what each sale adds towards covering fixed costs and then profit."],
          ["If each unit sold loses money after all its costs, selling more units will…", ["Fix the problem through scale", "Make no difference", "Raise the margin", "Increase the total loss"], 3, "Negative unit economics multiplied by volume is a bigger loss, unless scale itself lowers the cost per unit."],
        ],
      },
      {
        id: "biz5", title: "The three financial statements", minutes: 5,
        short: "Three reports describe any company: what it earned, what it owns and owes, and where its cash went.",
        points: [
          { h: "Profit and loss", t: "Covers a period — a month, a year. Revenue at the top, costs below, profit at the bottom. It answers: did we make money?" },
          { h: "Balance sheet", t: "A snapshot on one day. Assets (what the company owns), liabilities (what it owes) and equity (what belongs to the owners). It always balances: assets = liabilities + equity." },
          { h: "Cash flow statement", t: "Shows where cash came from and went in the period, in three parts: operations, investing (buying equipment) and financing (loans and money from owners)." },
          { h: "They connect", t: "Profit from the P&L adds to equity on the balance sheet. The change in cash on the cash flow statement equals the change in the cash line of the balance sheet. Read together, they show what one alone can hide." },
        ],
        example: "A company's P&L shows a healthy profit. Its balance sheet shows receivables doubling. Its cash flow statement shows cash from operations is negative. Together they say: it is selling well, but not collecting — the story from the last lesson, now visible in the reports.",
        tryThis: "Find the annual report of any listed company you know. Find the three statements and, in each, one number you can now explain.",
        terms: [["Profit and loss statement", "Revenue, costs and profit over a period"], ["Balance sheet", "Assets, liabilities and equity on one date"], ["Asset", "Something of value that the company owns"], ["Liability", "Something the company owes"]],
        checks: [
          ["Which statement shows what a company owns and owes on a particular day?", ["Profit and loss statement", "Balance sheet", "Cash flow statement", "Sales report"], 1, "The balance sheet is a snapshot of assets, liabilities and equity."],
          ["Which equation always holds on a balance sheet?", ["Revenue = costs + profit", "Cash = profit", "Assets = revenue − costs", "Assets = liabilities + equity"], 3, "Everything the company owns was paid for either by borrowing or by the owners."],
          ["A firm reports a profit, but cash from operations is negative. The likeliest reason is…", ["Customers have not yet paid, or stock has built up", "The accounts are certainly false", "It paid no tax", "Its revenue was zero"], 0, "Profit that is tied up in receivables or inventory has not become cash."],
        ],
      },
      {
        id: "biz6", title: "Return, payback and the value of time", minutes: 4,
        short: "Money now is worth more than the same money later. Every investment decision is a comparison across time.",
        points: [
          { h: "Why time matters", t: "A rupee today can be put to work and earn more; a rupee next year cannot yet. Inflation also wears away what it will buy. So a later rupee is worth less than one now." },
          { h: "Compounding", t: "Earning returns on past returns. At 12% a year, money roughly doubles in six years. A quick guide is the rule of 72: divide 72 by the yearly rate to get the years to double." },
          { h: "Return on investment", t: "Gain minus cost, divided by cost. Spend ₹1 lakh, get back ₹1.3 lakh: ROI is 30%. Always ask over what period — 30% in a month and 30% in five years are very different." },
          { h: "Payback period", t: "How long until the savings or earnings cover the upfront cost. It is simple and easy to explain, which is why buyers so often decide on it." },
        ],
        example: "An electric bike costs ₹30,000 more than a petrol one and saves ₹3,000 a month in fuel and service. Payback is ten months. After that, each month is ₹3,000 ahead. For a fleet owner, that one line is often the whole argument.",
        tryThis: "A machine costs ₹2,40,000 and saves ₹20,000 a month. What is the payback period? What is the gain after two years?",
        terms: [["Time value of money", "Money today is worth more than the same sum later"], ["Compounding", "Earning returns on earlier returns"], ["ROI", "Return on investment: (gain − cost) ÷ cost"], ["Payback period", "The time taken to recover the upfront cost"]],
        checks: [
          ["A ₹50,000 campaign brings ₹65,000 of gross profit. What is the ROI?", ["15%", "65%", "30%", "130%"], 2, "(65,000 − 50,000) ÷ 50,000 = 30%."],
          ["Equipment costs ₹60,000 and saves ₹5,000 a month. What is the payback period?", ["5 months", "12 months", "24 months", "60 months"], 1, "60,000 ÷ 5,000 = 12 months."],
          ["Why is ₹1 lakh today worth more than ₹1 lakh in three years?", ["It is not — they are equal", "Banks charge for holding money", "Notes wear out over time", "It can earn a return in the meantime, and inflation reduces what the later sum buys"], 3, "That is the time value of money."],
        ],
      },
    ],
  },

  /* ── critical thinking and decision making ───────────────────────────── */
  {
    key: "thinking", label: "Critical thinking & decisions", short: "Thinking",
    what: "Weighing claims, reading numbers honestly and choosing well when you cannot be sure.",
    lessons: [
      {
        id: "crit1", title: "Claims and evidence", minutes: 3,
        short: "Critical thinking starts with one habit: before accepting a claim, ask what supports it.",
        points: [
          { h: "Fact, opinion, guess", t: "A fact can be checked. An opinion is a judgement. A guess is a claim with nothing behind it yet. All three get stated in the same confident voice, so sort them yourself." },
          { h: "Ask for the source", t: "Who says so, and how would they know? A number with no source is a rumour. Go back to where it first came from — reports of reports drift." },
          { h: "How strong is it?", t: "One story is weak evidence. Many independent cases are stronger. A fair test, with a comparison, is stronger still. Match your confidence to the kind of evidence you have." },
          { h: "What would change my mind?", t: "If nothing could, you hold a belief, not a conclusion. Naming the evidence that would change your view keeps you honest and makes disagreement useful." },
        ],
        example: "'Reels get three times the reach.' Whose reels — ours or an agency's clients? Measured over how many posts, in which months? Compared with what? The claim may be true. Two minutes of questions tell you whether to plan a quarter around it.",
        tryThis: "Take one statistic you have repeated lately. Trace it to its original source. Does it say what you thought it said?",
        terms: [["Claim", "A statement that something is true"], ["Evidence", "Facts or observations that support or weaken a claim"], ["Source", "Where a piece of information originally came from"], ["Anecdote", "A single story offered as evidence"]],
        checks: [
          ["Which of these is the strongest evidence that a new headline works better?", ["A colleague says it feels stronger", "One customer praised it", "It is longer", "A fair test showing it got more clicks than the old one across many views"], 3, "A fair comparison over many cases beats an opinion or a single story."],
          ["A report quotes a striking number and gives no source. You should…", ["Treat it as unverified until you find where it came from", "Use it — numbers are facts", "Round it up", "Assume it is false"], 0, "Without a source it can be neither trusted nor dismissed; go and check."],
          ["Asking 'what would change my mind?' is useful because…", ["It shows you are undecided", "It keeps your view tied to evidence, not to habit", "It ends the discussion", "It proves you were wrong"], 1, "A view that no evidence could change is not a reasoned conclusion."],
        ],
      },
      {
        id: "crit2", title: "Correlation and causation", minutes: 4,
        short: "Two things moving together does not mean one causes the other. Mistaking the two is the most common error in reading data.",
        points: [
          { h: "Correlation", t: "Two things tend to rise and fall together. Ice-cream sales and sunburn both go up in summer; neither causes the other." },
          { h: "Three other explanations", t: "A hidden third factor may drive both (the summer heat). The cause may run the other way. Or it may be coincidence — look at enough pairs of numbers and some will match by chance." },
          { h: "How to get closer to cause", t: "A fair test: change one thing for one group and not for a similar group, and compare. Where a test is impossible, look for the effect appearing whenever the cause does, and in proportion to it." },
          { h: "Ask 'compared with what?'", t: "A number means little alone. Sales rose 20% after the campaign — and how much did they rise in the cities where it did not run?" },
        ],
        example: "Dealers who post daily sell more bikes. Does posting cause sales? Perhaps bigger dealers both sell more and have someone to post. Perhaps good sales give them more to post about. Only comparing similar dealers — or asking some to start posting and watching — would tell.",
        tryThis: "Find one 'X leads to Y' claim in a report or article. Write down a possible third factor, and how the cause might run the other way.",
        terms: [["Correlation", "Two things that tend to move together"], ["Causation", "One thing actually producing another"], ["Confounder", "A hidden factor that affects both things"], ["Control group", "A similar group left unchanged, for comparison"]],
        checks: [
          ["Cities with more showrooms have more EV sales. What can you safely conclude?", ["Showrooms cause the sales", "Sales cause the showrooms", "The two are related; the cause is not yet known", "Nothing at all"], 2, "Large cities may have more of both; the link by itself does not show cause."],
          ["A hidden factor that drives both of two correlated things is called a…", ["Control", "Confounder", "Coincidence", "Constant"], 1, "A confounder makes two things move together without either causing the other."],
          ["What is the most reliable way to show that a change caused a result?", ["Make the change for one group and compare it with a similar group left alone", "Ask people whether they think it worked", "Look at one month of data", "Choose the explanation that sounds best"], 0, "A fair comparison removes other explanations."],
        ],
      },
      {
        id: "crit3", title: "Numbers that mislead", minutes: 4,
        short: "A number can be accurate and still give the wrong picture. A few questions catch most of the tricks.",
        points: [
          { h: "Percent of what?", t: "'Up 100%' may mean from two to four. Always ask for the actual numbers behind a percentage, and what the base was." },
          { h: "Small samples swing", t: "Three posts or ten survey answers can show almost anything by chance. The fewer the cases, the less a difference means." },
          { h: "Which average?", t: "The mean is pulled by extremes: one viral post lifts the 'average reach' far above a typical post. The median — the middle value — often describes the typical case better." },
          { h: "Who is missing?", t: "We tend to see only the survivors: the customers who stayed, the campaigns that got written up. Ask what the picture would look like if the missing cases were included." },
        ],
        example: "'Average reach per post: 12,000.' Nine posts reached about 2,000 each and one reached 1,02,000. The mean is true and describes none of them. The median, 2,000, is what to expect from the next post.",
        tryThis: "Take last month's posts. Work out the mean reach and the median reach. Which one would you quote in a plan, and why?",
        terms: [["Base", "The starting number a percentage is worked out from"], ["Sample size", "How many cases a figure rests on"], ["Median", "The middle value when all are put in order"], ["Survivorship bias", "Judging from the cases that lasted and overlooking the rest"]],
        checks: [
          ["'Enquiries doubled this week.' What should you ask first?", ["Who wrote the post", "Which colour was used", "Doubled from what number?", "Whether it will double again"], 2, "Going from 2 to 4 and from 200 to 400 are both 'doubled' and mean very different things."],
          ["Nine posts reach 1,000 people each and one reaches 91,000. Which figure best describes a typical post?", ["The mean, 10,000", "The total, 1,00,000", "The highest, 91,000", "The median, 1,000"], 3, "The median is not dragged up by one extreme value."],
          ["Studying only successful campaigns to learn what works is an example of…", ["Survivorship bias", "A fair test", "A large sample", "Loss aversion"], 0, "The failures, which may have done the same things, are left out of view."],
        ],
      },
      {
        id: "crit4", title: "Framing the decision", minutes: 4,
        short: "Most bad decisions are good answers to the wrong question. Spend time on the question before the answer.",
        points: [
          { h: "State the real problem", t: "'Should we run this ad?' is narrower than 'How do we get 200 enquiries this month?' Ask what you are actually trying to achieve, and write it down." },
          { h: "More than two options", t: "'Yes or no' and 'A or B' hide other choices. Push for at least three, including doing nothing and doing something smaller first." },
          { h: "Decide how you will judge", t: "Name the few things that matter — cost, speed, risk, effect on customers — before comparing options. Otherwise the liveliest argument wins." },
          { h: "Can it be undone?", t: "A decision that is cheap to reverse should be made fast and tested. One that is costly or impossible to reverse deserves more time and more opinions." },
        ],
        example: "'Should we sponsor the expo for ₹3 lakh?' Reframed: 'What is the best use of ₹3 lakh to reach fleet owners this quarter?' Now the expo competes with dealer events, a targeted campaign, or half of each — and you can compare them on cost per serious conversation.",
        tryThis: "Take a decision in front of you. Write the goal behind it, three options, and two measures you will judge them by.",
        terms: [["Framing", "How a question or choice is set up"], ["Criteria", "The measures by which options are judged"], ["Reversible decision", "One that can be undone at low cost"]],
        checks: [
          ["Why look for a third option when a choice is presented as A or B?", ["To delay the decision", "To confuse the team", "A two-way choice often hides better alternatives", "Three is a lucky number"], 2, "Widening the options is one of the simplest ways to decide better."],
          ["When should you set the measures for judging the options?", ["After choosing", "Before comparing them", "Only if someone objects", "Never — go on instinct"], 1, "Setting them first stops the choice being steered by whoever argues loudest."],
          ["A decision is cheap and easy to undo. The sensible approach is to…", ["Study it for months", "Avoid making it", "Send it to the most senior person", "Decide quickly, try it, and adjust"], 3, "The cost of being wrong is low, so speed and learning matter more."],
        ],
      },
      {
        id: "crit5", title: "Thinking in probabilities", minutes: 4,
        short: "The future is uncertain. Good decision-makers think in likelihoods, not certainties, and judge themselves on the choice, not the luck.",
        points: [
          { h: "Say how sure you are", t: "'It will work' hides your real view. 'I think there is a 70% chance' can be discussed, compared and checked later. A rough number is better than none." },
          { h: "Expected value", t: "Multiply each outcome by its chance and add them up. A 20% chance of gaining ₹10 lakh is worth ₹2 lakh on average. If the cost of trying is below that, it is a good bet — even though it will usually fail." },
          { h: "Decision and outcome are different", t: "A good decision can turn out badly, and a bad one can get lucky. Judge a choice by what was known and how it was reasoned, not only by the result." },
          { h: "Do not bet what you cannot lose", t: "Expected value assumes you can play again. If one bad result would end the game — the whole budget on one event — the average does not protect you." },
        ],
        example: "Three small campaigns at ₹50,000 each, every one with perhaps a one-in-three chance of working well, will likely give one success and two lessons. One ₹1.5 lakh campaign with the same odds will most often leave nothing. Same money, same odds, very different risk.",
        tryThis: "Before your next campaign, write down your honest percentage chance that it meets its target. Afterwards, check. Do it ten times and see how well calibrated you are.",
        terms: [["Probability", "How likely something is, from 0 to 100%"], ["Expected value", "The average result if a choice were repeated many times"], ["Calibration", "How well your stated confidence matches how often you are right"]],
        checks: [
          ["A bet has a 25% chance of returning ₹8,000 and otherwise returns nothing. What is its expected value?", ["₹2,000", "₹8,000", "₹4,000", "₹0"], 0, "0.25 × 8,000 = ₹2,000."],
          ["A well-reasoned decision turns out badly through bad luck. It was…", ["A bad decision", "Proof that planning is pointless", "Still a good decision", "Somebody's fault"], 2, "Quality of decision and quality of outcome are separate; judge the reasoning with what was known."],
          ["Why spread a budget across several small tests?", ["It always costs less", "It guarantees that every test succeeds", "It avoids having to measure anything", "It lowers the chance of losing everything on one outcome"], 3, "Several independent tries reduce the risk and teach more."],
        ],
      },
      {
        id: "crit6", title: "Pre-mortems and second opinions", minutes: 4,
        short: "We are poor at seeing the flaws in our own plans. A few simple routines borrow other people's eyes.",
        points: [
          { h: "The pre-mortem", t: "Before starting, imagine it is six months later and the plan has failed badly. Everyone writes down why. It is easier to find reasons for a failure that has 'happened' than to criticise a plan people like." },
          { h: "Invite disagreement", t: "Ask one person to argue the other side, or ask 'what am I missing?' before you give your own view. When the senior person speaks first, everyone else tends to agree." },
          { h: "Sunk costs are gone", t: "Money and time already spent cannot be got back and should not decide what happens next. The only question is: from here, is going on better than stopping?" },
          { h: "Opportunity cost", t: "Every choice costs the best thing you could have done instead. 'Is this worth doing?' is incomplete; 'Is this the best use of the time and money?' is the full question." },
        ],
        example: "Two months and ₹2 lakh into a video series that nobody is watching, the team says 'we have come too far to stop'. That is the sunk cost talking. The honest question: would we start this today, knowing what we know? If not, stop — and spend the next ₹2 lakh on what is working.",
        tryThis: "Run a ten-minute pre-mortem on your next project: 'It failed. Why?' Collect every answer without arguing, then pick the two most likely and plan against them.",
        terms: [["Pre-mortem", "Imagining that a plan has failed, to find its weak points beforehand"], ["Sunk cost", "Money or time already spent that cannot be recovered"], ["Opportunity cost", "The value of the best alternative given up"], ["Groupthink", "A group agreeing to keep the peace, not because it is right"]],
        checks: [
          ["What is a pre-mortem?", ["A review held after a project fails", "Imagining in advance that the plan failed, and listing why", "A budget forecast", "A celebration before launch"], 1, "It brings out the risks while there is still time to act on them."],
          ["'We have already spent so much that we cannot stop now' is an example of…", ["Opportunity cost", "A pre-mortem", "Expected value", "The sunk cost fallacy"], 3, "Past spending cannot be recovered and should not drive the next decision."],
          ["In a meeting, why should the most senior person give their opinion last?", ["So that the others say what they really think first", "To save time", "Because seniors need longer to think", "It makes no difference"], 0, "People tend to fall in line with a senior view once they have heard it."],
        ],
      },
    ],
  },

  /* ── leadership and teamwork ─────────────────────────────────────────── */
  {
    key: "leadership", label: "Leadership & teamwork", short: "Leadership",
    what: "Getting good work done with other people — with or without a title.",
    lessons: [
      {
        id: "lead1", title: "What leading really is", minutes: 3,
        short: "Leadership is not a job title. It is helping a group see where it is going and get there.",
        points: [
          { h: "Direction", t: "People do their best work when they know the goal and why it matters. A leader's first job is to make that clear, and to keep saying it." },
          { h: "Leading and managing", t: "Managing is keeping things running: plans, schedules, follow-up. Leading is setting direction and bringing people along. A team needs both, often from the same person." },
          { h: "Example", t: "People copy what leaders do, not what they say. If you want deadlines kept, keep yours. If you want mistakes owned up to, own up to yours first." },
          { h: "Anyone can lead", t: "Spotting a problem, proposing a fix and helping a colleague through it is leadership. You do not need permission or a team to start." },
        ],
        example: "Two briefs for the same shoot. One: 'Get me ten photos by Friday.' The other: 'Dealers need photos that show the load carrier in real use, because that is what buyers ask about. Ten by Friday.' The second gets better photos — the team knows what good looks like.",
        tryThis: "For one task you are giving or doing this week, write the 'why' in a single sentence. Share it with whoever is involved.",
        terms: [["Leadership", "Setting direction and bringing people with you"], ["Management", "Organising work so that it gets done"], ["Leading by example", "Doing yourself what you ask of others"]],
        checks: [
          ["Which of these is the clearest act of leadership?", ["Having the biggest title", "Working the longest hours", "Making a goal clear and helping others reach it", "Checking every detail yourself"], 2, "Leadership is about direction and bringing people along, not rank or hours."],
          ["Why explain the 'why' behind a task?", ["People can then make good choices without being told each step", "To make the meeting longer", "Because the rules require it", "To show how much you know"], 0, "Knowing the purpose lets people use their own judgement."],
          ["A manager often arrives late and demands punctuality. The team will most likely…", ["Become punctual", "Ask for a written policy", "Leave at once", "Follow what the manager does, not what the manager says"], 3, "Behaviour is copied; instructions that contradict it are ignored."],
        ],
      },
      {
        id: "lead2", title: "Trust and psychological safety", minutes: 4,
        short: "The best teams are not the ones with the best individuals. They are the ones where people can speak up.",
        points: [
          { h: "What it is", t: "Psychological safety — a term from researcher Amy Edmondson — is a shared belief that you will not be punished or humiliated for asking a question, admitting a mistake or raising a concern." },
          { h: "Why it matters", t: "When Google studied its own teams, it found psychological safety was the factor that best told strong teams from weak ones — ahead of who was on the team. Problems get raised early, when they are still cheap." },
          { h: "Not the same as being nice", t: "A safe team is not a comfortable one. It can hold high standards and disagree openly precisely because nobody fears being attacked for it." },
          { h: "How it is built", t: "Ask questions and listen to the answers. Admit your own mistakes. Thank the person who brings bad news. One sarcastic reply to an honest question can undo months of this." },
        ],
        example: "An executive notices that a poster about to be published has the wrong price. In one team she says so, and it is fixed in a minute. In another, the last person who pointed out an error was mocked — so she stays quiet, and it goes out.",
        tryThis: "At your next team discussion, ask 'What might we be getting wrong here?' — and thank the first person who answers.",
        terms: [["Psychological safety", "Feeling able to speak up without fear of being punished"], ["Trust", "Confidence that others are honest, capable and mean well"], ["Speaking up", "Raising a question, a concern or a mistake"]],
        checks: [
          ["What is psychological safety?", ["A team in which nobody ever disagrees", "The belief that you can speak up without being punished or humiliated", "A workplace with no deadlines", "A health and safety policy"], 1, "It is about feeling safe to take the risk of speaking, not about comfort or agreement."],
          ["A colleague tells you about a mistake in your plan. The best response for the team is…", ["To defend the plan", "To ignore it", "To point out one of their mistakes", "To thank them and look into it"], 3, "Rewarding bad news with thanks is what keeps it coming."],
          ["High psychological safety means that standards are…", ["Not affected — a team can be both safe and demanding", "Always lower", "Unimportant", "Set by the newest member"], 0, "The best teams combine safety with high expectations."],
        ],
      },
      {
        id: "lead3", title: "Giving and receiving feedback", minutes: 4,
        short: "Feedback is information that helps someone do better. Given well, it is one of the kindest things a colleague can offer.",
        points: [
          { h: "Be specific and prompt", t: "'Good job' teaches nothing. 'The first line of that caption made the benefit clear in five words' tells the person what to repeat. Say it soon, while the work is fresh." },
          { h: "Situation, behaviour, impact", t: "A simple structure: when and where it happened, what the person did, and the effect it had. Talk about the action, not the person's character." },
          { h: "Praise matters as much", t: "People improve by knowing what works as well as what does not. Notice good work in detail and say so, in front of others where it fits; give criticism in private." },
          { h: "Receiving it", t: "Listen all the way through. Ask a question to understand. Say thank you. You can decide later what to do with it; arguing at once teaches people to stop telling you." },
        ],
        example: "Not: 'Your reports are careless.' But: 'In Monday's report (situation), three of the reach figures did not match the dashboard (behaviour), and the manager quoted one to a dealer and had to correct it (impact). Can we add a check before it goes out?'",
        tryThis: "Give one piece of specific, positive feedback today using situation, behaviour, impact. Notice how the person responds.",
        terms: [["Feedback", "Information about how something was done, given to help"], ["Situation–Behaviour–Impact", "A three-step way to give clear feedback"], ["Constructive", "Aimed at improving the work, not at blaming"]],
        checks: [
          ["Which is the most useful feedback?", ["'Great work!'", "'You need to be more professional'", "'In yesterday's call, you summed up the next steps at the end, so everyone left knowing what to do'", "'It was fine'"], 2, "It names the situation, the behaviour and its effect, so the person knows what to repeat."],
          ["Good feedback is about…", ["What the person did and the effect it had", "The person's character", "Things from last year", "What other people have said about them"], 0, "Actions can be changed; attacks on character only make people defensive."],
          ["When you receive feedback you disagree with, the best first step is to…", ["Explain at once why it is wrong", "Stop asking for feedback", "Give feedback back in return", "Listen, ask a question to understand, and say thank you"], 3, "You can weigh it later; reacting defensively stops people being honest with you."],
        ],
      },
      {
        id: "lead4", title: "Delegation and ownership", minutes: 4,
        short: "Delegating is not handing off chores. It is giving someone a result to own, with what they need to deliver it.",
        points: [
          { h: "Hand over the result", t: "Say what the outcome should be, why it matters, by when, and what cannot be compromised. Leave the 'how' to the person where you can — that is where they learn." },
          { h: "One owner", t: "A task that belongs to 'the team' belongs to nobody. Every piece of work needs one named person who is answerable for it, even when several people help." },
          { h: "Agree the check-ins", t: "Settle at the start when you will look at progress. That lets you step back without disappearing, and lets them work without you hovering." },
          { h: "Responsibility stays with you", t: "You can hand over the work and the authority to do it. You stay accountable for the result. If it goes wrong, look first at how clearly you briefed it." },
        ],
        example: "Weak: 'Can someone sort out the dealer event?' Strong: 'Priya, you own the Pune dealer event on the 14th. The aim is twenty dealers in the room and every one leaving with the new price list. Budget ₹60,000. Let us look at the plan on Monday and the guest list on Thursday.'",
        tryThis: "Take one task you keep doing yourself that someone else could learn. Write the result, the deadline, the limits and the check-in dates — then hand it over.",
        terms: [["Delegation", "Giving someone the responsibility and authority for a result"], ["Ownership", "Being the one person answerable for an outcome"], ["Accountability", "Having to answer for the result"], ["Micromanaging", "Controlling how every small step is done"]],
        checks: [
          ["What should a good hand-over make clear?", ["Every step to take, in order", "The result, why it matters, the deadline and the limits", "Only the deadline", "Nothing — let them work it out"], 1, "A clear outcome and clear limits, with freedom in the method, is what lets someone own the work."],
          ["A task is assigned to 'the whole team'. What usually happens?", ["Everybody does it", "It is done twice as fast", "The newest person does it", "Nobody feels responsible and it slips"], 3, "Without one named owner, each person assumes someone else has it."],
          ["After you delegate a task, who is still accountable for the result?", ["You are, even though someone else does the work", "Only the person who does it", "Nobody", "Whoever notices a problem first"], 0, "Authority can be handed over; accountability for the outcome stays with the one who delegated."],
        ],
      },
      {
        id: "lead5", title: "Meetings and team decisions", minutes: 4,
        short: "A meeting is expensive: its cost is everyone's time added together. It should end with something decided or something learned.",
        points: [
          { h: "Purpose first", t: "Is it to decide, to solve, or to inform? If it is only to inform, a message may do. Put the purpose and the questions to answer in the invite." },
          { h: "The right people, prepared", t: "Invite those needed for the decision, and send material in advance. A meeting spent reading the document aloud is one that started unprepared." },
          { h: "Know who decides", t: "Before the discussion, be clear how the decision will be made: one person after hearing views, or by agreement. People accept a decision they argued against far more easily if they knew the rules." },
          { h: "End with who, what, when", t: "Close by reading back each action, its one owner and its date. Send it round the same day. A decision nobody wrote down gets made again next week." },
        ],
        example: "A weekly content meeting used to run for an hour with nothing recorded. Now it has three fixed questions — what went out, what is stuck, what is next — a thirty-minute limit, and ends with a list: 'Poster copy — Arjun — Wednesday'. It is shorter, and the work moves.",
        tryThis: "For your next meeting, write its purpose in one line and the decision you need from it. At the end, read the actions, owners and dates aloud.",
        terms: [["Agenda", "The list of what a meeting will cover and why"], ["Decision-maker", "The person who makes the final call"], ["Action item", "A task agreed in a meeting, with an owner and a date"]],
        checks: [
          ["What should every meeting end with?", ["A date for the next meeting only", "A vote of thanks", "A clear list of actions, each with one owner and a date", "A summary of who spoke most"], 2, "Without recorded actions and owners, decisions fade and get made again."],
          ["A meeting exists only to share information nobody needs to discuss. The better choice is often to…", ["Send a written update", "Make it longer", "Invite more people", "Hold it twice"], 0, "Meetings are for deciding and solving; plain information travels well in writing."],
          ["Why be clear beforehand about who will make the decision?", ["It shortens the agenda", "It keeps junior people quiet", "It avoids writing notes", "People accept the outcome more readily, even if they disagreed"], 3, "Knowing the process in advance makes the result feel fair."],
        ],
      },
      {
        id: "lead6", title: "Handling conflict", minutes: 4,
        short: "Disagreement about the work makes the work better. It is conflict between people, left unspoken, that harms a team.",
        points: [
          { h: "Two kinds", t: "Task conflict is disagreement about ideas, plans and priorities, and in moderation it improves decisions. Relationship conflict is personal friction, and it helps nobody. Keep the first from turning into the second." },
          { h: "Interests, not positions", t: "A position is what someone says they want. An interest is why they want it. 'I need it by Monday' and 'I cannot do it before Wednesday' collide; the reasons behind them often leave room for a solution." },
          { h: "Listen first, then describe", t: "Let the other person finish and say back what you heard. Then describe the problem as something the two of you face together, not as a fault in them." },
          { h: "Disagree, then commit", t: "Say your objection clearly while the matter is open. Once it is decided, support it fully. Quietly working against a decision does more harm than losing the argument." },
        ],
        example: "Sales wants the poster on Monday; design says Wednesday. Positions clash. Interests: sales needs something to show a dealer at a Monday meeting; design does not want to release unchecked prices. Solution: a draft marked 'not for print' on Monday, the final on Wednesday.",
        tryThis: "Think of a disagreement at work. Write each side's position, then each side's reason. Is there an option that meets both reasons?",
        terms: [["Task conflict", "Disagreement about the work itself"], ["Position", "What someone says they want"], ["Interest", "The underlying reason they want it"], ["Disagree and commit", "Voicing an objection, then backing the decision once made"]],
        checks: [
          ["Which kind of conflict can make a team's decisions better?", ["Personal dislike between two members", "Respectful disagreement about ideas and plans", "Gossip", "Avoiding each other"], 1, "Task conflict brings out more information and options; personal conflict only damages trust."],
          ["In a dispute, what is an 'interest'?", ["The reason behind what someone is asking for", "The first thing a person demands", "A hobby", "The amount of money involved"], 0, "Positions often clash where the interests underneath can both be met."],
          ["A decision goes against your view after a fair discussion. The best response is to…", ["Quietly do it your own way", "Reopen it at every meeting", "Complain to others", "Support it fully, having said your piece"], 3, "Disagree openly, then commit; undermining a decision harms the whole team."],
        ],
      },
    ],
  },
];

export type SubjectLesson = Lesson & { subject: string };
export const SUBJECT_LESSONS: SubjectLesson[] = SUBJECTS.flatMap((s) => s.lessons.map((l) => ({ ...l, subject: s.key })));
export const subjectLessonById = (id: string) => SUBJECT_LESSONS.find((l) => l.id === id);
export const subjectByKey = (key: string) => SUBJECTS.find((s) => s.key === key);

/* ── the learning map ──────────────────────────────────────────────────── */

/* How well somebody knows a set of lessons, 0–100: the best check score on each lesson, as a
   share of its questions, averaged over every lesson in the set. A lesson never tried counts
   as nothing, so the figure is how much of the whole subject has gone in — not how well the
   two lessons somebody happened to do went. */
export function masteryOf(lessons: { id: string; checks: unknown[] | number }[], done: Record<string, { best: number; total: number } | undefined>): number {
  if (!lessons.length) return 0;
  const sum = lessons.reduce((n, l) => {
    const p = done[l.id];
    const total = p?.total || (typeof l.checks === "number" ? l.checks : l.checks.length);
    return n + (p && total ? Math.min(1, p.best / total) : 0);
  }, 0);
  return Math.round((sum / lessons.length) * 100);
}
