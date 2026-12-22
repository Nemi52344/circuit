import { handleUser, ok, bad, readJson } from "@/lib/http";
import { can } from "@/lib/auth";
import { listBlogs, blogIdeas, blogExamples, startBlog, redoBlog, saveBlog, setBlogApproved, deleteBlog, findBlogIdeas, addBlogExample, removeBlogExample } from "@/lib/blogs";

export const runtime = "nodejs";

/* Blog articles for the brand in front: the list, what to write next, and each thing a person
   can do to one. Writing and editing need "create"; approving needs "approve". */
export const GET = handleUser(async () => ok({ blogs: listBlogs(), ideas: blogIdeas(), examples: blogExamples() }));

type Body = { action?: string; id?: string; topic?: string; keyword?: string; length?: string; notes?: string; change?: string; title?: string; description?: string; slug?: string; keywords?: string; body?: string; url?: string; text?: string };

export const POST = handleUser(async (req, user) => {
  const b = await readJson<Body>(req);
  /* Before the first account exists there is nobody to check. */
  const may = (what: "create" | "approve") => !user || can(user, what);
  const approving = b.action === "approve" || b.action === "unapprove";
  if (!may(approving ? "approve" : "create")) return bad(approving ? "Approving a blog is not part of your role." : "Writing blogs is not part of your role.", 403);
  let opened = b.id || "";
  switch (b.action) {
    case "write": opened = startBlog(b, user?.name || "").id; break;
    case "ideas": findBlogIdeas(); break;
    case "redo": if (!b.id) return bad("Which blog?"); redoBlog(b.id, b.change); break;
    case "save": if (!b.id) return bad("Which blog?"); saveBlog(b.id, b); break;
    case "approve": case "unapprove": if (!b.id) return bad("Which blog?"); setBlogApproved(b.id, b.action === "approve"); break;
    case "example-add": await addBlogExample(b); break;
    case "example-remove": if (!b.id) return bad("Which one?"); removeBlogExample(b.id); opened = ""; break;
    case "delete": if (!b.id) return bad("Which blog?"); deleteBlog(b.id); opened = ""; break;
    default: return bad("Unknown action");
  }
  return ok({ blogs: listBlogs(), ideas: blogIdeas(), examples: blogExamples(), opened });
});
