// This line shows a popup when the page loads
alert("JavaScript is connected successfully!");

// Get the button from HTML
let button = document.getElementById("changeButton");

// Get the paragraph from HTML
let message = document.getElementById("message");

// When button is clicked, run this code
button.addEventListener("click", function () {
  message.textContent = "Great! You clicked the button using JavaScript.";
});