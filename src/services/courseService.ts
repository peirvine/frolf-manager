import type { Result } from '../types'
// import { DataStore } from '@aws-amplify/datastore';
// import { Courses } from '../models/index';

export interface CourseLayout {
  Name: string
  Par: number
}

export interface Course {
  id?: number | string
  name?: string
  layouts?: CourseLayout[]
  CourseName?: string
  Layouts?: CourseLayout[]
}

export async function getCourses(): Promise<Course[] | undefined> {
  // const models = await DataStore.query(Courses);
  // return models
  return undefined
}

export function createCourse ( course: Course ): Result | undefined {
  // createCourseInAmazon(course)
  // return {code: "success", message: "Course Added Successfully"}
  return undefined
}

export async function createCourseInAmazon ( course: Course ): Promise<void> {
  // await DataStore.save(
  //   new Courses({
  //     "CourseName": course.name,
  //     "Layouts": course.layouts
  //   })
  // );
}

export async function updateCourse ( course: Course ): Promise<void> {
  // const original = await DataStore.query(Courses, course.id);

  // /* Models in DataStore are immutable. To update a record you must use the copyOf function
  // to apply updates to the item’s fields rather than mutating the instance directly */
  // await DataStore.save(Courses.copyOf(original, item => {
  //     item.CourseName = course.name
  //     item.Layouts = course.layouts
  //   // Update the values on {item} variable to update DataStore entry
  // }));
}

export async function deleteCourse ( course: Course ): Promise<void> {
  // const modelToDelete = await DataStore.query(Courses, 123456789);
  // DataStore.delete(modelToDelete);
}
