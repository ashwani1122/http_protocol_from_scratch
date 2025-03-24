
import './App.css'

function App() {
  const sendMessage = () => {
    console.log('send message')
  }
  return(<>
  <div>
    <h1>Chat App</h1>
    <input style={{width: '50%'}}  placeholder="Ente..."/>
    <button style={{padding: '10px'}} onClick={sendMessage}>Send</button>
  </div>
    </>
  )
}

export default App
