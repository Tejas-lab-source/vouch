// @ts-check
import { skeletonOf } from './normalise.js';

/**
 * A short list of common Indian first names (ADR 0074). Written for this project from general
 * knowledge of common given names: it is not copied from any dataset, so it carries no license.
 * An admin can add names through the blocklist editor (category `name`). A match to a real
 * student's name at the author's college always blocks; a match to this list blocks when the
 * word is long and unambiguous and otherwise sends the post to a person.
 */
const NAMES = `
aarav aarohi aaditya aadhya aakash aanya aarti aarushi abhay abhijeet abhilash abhinav abhishek
adarsh aditi aditya advait agastya ajay ajit akanksha akash akhil akshay akshara alok aman amar
amisha amit amita amrita anand ananya anil anirudh anita anjali ankit ankita ankur anmol annu
anshika anshul anu anupam anurag anushka anvi apoorva archana arjun arnav aryan arvind asha ashish
ashok ashwin atul avani avinash ayaan ayush bhavna bhavya bharat bhumi bhuvan chaitanya chandan
charu chetan chirag daksh darshan deepak deepika deepak devansh dhruv dhanush digvijay diksha dinesh
disha divya divyansh eesha esha farhan faizan gagan garima gaurav gaurang gautam gayatri geeta
girish gopal govind gunjan gurpreet hardik harish harsh harshita harshit hemant himani hrithik
isha ishaan ishita jagdish jaideep jatin jayant jaya jiya kabir kajal kamal kamini kanika karan
karishma karthik kartik kavita kavya keshav ketan khushi kirti kishore komal krish krishna kriti
kunal kushal lakshmi lalit lavanya lokesh madhav madhuri mahesh mahima malini manas manish manisha
manoj mansi mayank meena meera megha mehul mihir mohan mohit mohini mukesh mukul muskan nainika
naman nandini narendra naveen navya neelam neha nidhi nikhil nikita nilesh nimisha nirmal nisha
nishant nitin nitya ojas palak pallavi pankaj paras parth parul payal piyush poonam pooja prabhat
pradeep pragya prakash pranav pranjal prasad pratik pratiksha preeti prerna priya priyanka pulkit
punit radhika raghav rahul rajat rajesh rajiv rakesh ramesh ranveer rashmi rathod ravi rekha
revati riddhi rishabh rishi ritesh ritika riya rohan rohit roshni ruchi rudra sachin sagar sahil
sakshi samar samarth sameer samiksha sandeep sanjana sanjay sanjeev sanket sanskar sanya sapna
sarthak sarika saumya saurabh shailesh shakti shalini shantanu sharad shikha shiv shivam shivani
shlok shobhit shraddha shreya shreyas shruti shubham siddharth simran smita sneha snehal sonal
sonam soumya srishti subhash sudhir suhana sujata sumit sunil suraj suresh surya sushant swara
swati tanay tanisha tanmay tanvi tanya tarun tejas tejaswi trisha tushar uday ujjwal uma umesh
urvashi utkarsh vaibhav vaishali vandana varun vedant vidhi vijay vikas vikram vimal vinay vineet
vipul viraj virat vishal vishnu vivek yash yashika yashvi yogesh yuvraj zoya
`
  .split(/\s+/)
  .filter(Boolean);

/**
 * Names that are also ordinary words or nicknames (Rose, Sunny, Hero, Prince, Raja). A match to
 * one of these alone never blocks: it goes to a person, unless it is the name of a real student
 * at the author's college (that always blocks).
 */
const AMBIGUOUS = `
rose sunny hero prince raja king queen honey happy lucky pinky rocky bunty rani sweety
guddu golu pappu munna chotu bablu sonu monu tinku bittu ram sai raj dev om ali ben jay jai hari
`
  .split(/\s+/)
  .filter(Boolean);

/** The normalised forms, as the matchers compare them. */
export const COMMON_FIRST_NAMES = new Set(NAMES.map(skeletonOf).filter((n) => n.length >= 3));
export const AMBIGUOUS_NAMES = new Set(AMBIGUOUS.map(skeletonOf));
