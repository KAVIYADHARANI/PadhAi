import { describe, expect, it } from "vitest";
import { pickCourse } from "../services/pickCourse";
import type { Course, Topic } from "../types";

const course = (id: number, name: string) => ({ id, name }) as Course;
const courses = [course(1, "Biology"), course(2, "Introduction to FPGA")];
const topics = { 1: [{ name: "Calvin Cycle" }] as Topic[], 2: [{ name: "Pipeline Hazards" }] as Topic[] };

describe("pickCourse", () => {
  it("finds the course from a topic or course name, also in Tanglish", () => {
    expect(pickCourse("mam calvin cycle pathi sollu", courses, topics)?.id).toBe(1);
    expect(pickCourse("What are pipeline hazards?", courses, topics)?.id).toBe(2);
    expect(pickCourse("fpga na enna", courses, topics)?.id).toBe(2);
  });

  it("returns nothing when no course matches", () => {
    expect(pickCourse("inniku naan enna padikanum", courses, topics)).toBeNull();
  });
});
